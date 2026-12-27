"""Generate tests against the private Move functions in an isolated package.
Oracle eagerly advances one epoch at a time; Move sync is called only at actions.
"""
from pathlib import Path
import random
import shutil
import subprocess
import tempfile

HERE=Path(__file__).resolve().parent
PACKAGE=HERE.parent/'anemone_savings'


def key(i):
    return f'object::id_from_address(@0x{i:x})'


class Trace:
    def __init__(self,name):
        self.now=self.carry=self.funds=0
        self.active={}
        self.vested={}
        self.code=[f"""
#[test]
fun {name}() {{
    let mut ctx = tx_context::dummy();
    let mut pool = Pool {{ id: object::new(&mut ctx), sealed: true, treasury: @0xc,
        funds: balance::zero(), carry: 0, exit_revenue: 0, yield_revenue: 0, creation_revenue: 0, active: vector[] }};
"""]

    def allocate(self):
        weights={i:u*(self.now-a) for i,(a,b,u,d) in self.active.items() if a<self.now<b}
        if not weights or not self.carry:
            return
        total=sum(weights.values())
        parts={i:(w*self.carry)//total for i,w in weights.items()}
        winner=min(weights,key=lambda i:(-weights[i],i))
        parts[winner]+=self.carry-sum(parts.values())
        for i,q in parts.items():
            self.active[i][3]+=q
        self.carry=0

    def sync(self,epoch):
        if epoch<self.now:
            raise ValueError('nonmonotonic epoch')
        while self.now<epoch:
            self.now+=1
            for i in list(self.active):
                if self.active[i][1]==self.now:
                    self.vested[i]=self.active.pop(i)[3]
            self.allocate()
        self.code.append(f'sync(&mut pool,{epoch});')
        self.check()

    def check(self):
        if self.funds!=self.carry+sum(v[3] for v in self.active.values())+sum(self.vested.values()):
            raise ValueError('oracle imbalance')
        self.code.append(f'assert!(pool.active.length()=={len(self.active)} && pool.carry=={self.carry} && pool.funds.value()=={self.funds});')

    def add(self,i,term,units):
        a=self.now+1
        self.active[i]=[a,a+term,units,0]
        self.code.append(f'pool.active.push_back(Slot {{ position:{key(i)}, start:{a}, end:{a+term}, units:{units}, bonus:0 }});')

    def exit(self,i,r):
        # r is net reward returned after the exit share. i=0 models a short CD.
        b=self.active.pop(i)[3] if i else 0
        self.funds+=r
        self.carry+=r+b
        self.allocate()
        self.code.append(f"""
    let pending = take_credit(&mut pool,{key(i)});
    assert!(pending=={b});
    pool.funds.join(balance::create_for_testing<SUI>({r}));
    pool.carry = pool.carry + pending + {r};
    allocate(&mut pool,{self.now});
    assert!(take_credit(&mut pool,{key(i)})==0);""")
        self.check()

    def pay(self,i):
        expected=self.vested.pop(i)
        self.funds-=expected
        self.code.append(f"""
    assert!(df::exists(&pool.id,{key(i)}) == {str(expected>0).lower()});
    let paid = take_credit(&mut pool,{key(i)});
    assert!(paid=={expected});
    balance::destroy_for_testing(pool.funds.split(paid));
    assert!(!df::exists(&pool.id,{key(i)}));
    assert!(take_credit(&mut pool,{key(i)})==0);""")
        self.check()

    def finish(self):
        self.sync(1600)
        for i in sorted(self.vested,reverse=True):
            self.pay(i)
        self.code.append("""
    let Pool {id, funds, active, treasury:_, sealed:_, carry:_, exit_revenue:_, yield_revenue:_, creation_revenue:_} = pool;
    assert!(active.is_empty());
    id.delete();
    balance::destroy_for_testing(funds);
}
""")
        return '\n'.join(self.code)


def cases():
    t=Trace('full_registry_tied_weights')
    for i in range(64,0,-1):
        t.add(i,30,12_000_000_000)
    t.sync(2)
    t.exit(0,127)  # 63 residual units go to ID 1 at the last index
    yield t.finish()
    t=Trace('idle_carry_skips_later_cohort')
    t.exit(0,733)
    t.sync(12)
    t.add(4,30,10_000_000_000)
    t.sync(13)
    t.add(5,1460,12_000_000_000)
    t.sync(77)
    t.exit(0,93)
    t.pay(4)
    yield t.finish()
    for seed in range(16):
        rnd=random.Random(seed)
        t=Trace(f'eager_vs_lazy_{seed}')
        t.exit(0,rnd.randint(1,1000))
        for i in range(1,15):
            t.sync(t.now+rnd.choice([0,0,1,2,5,20]))
            t.add(i,rnd.choice([30,31,60,1460]),(10 if i%2 else 12)*rnd.randint(10**9,10**13))
            if t.vested:
                t.pay(rnd.choice(sorted(t.vested)))
            candidates=[k for k in t.active if k%2]
            t.exit(rnd.choice([0,0]+candidates),rnd.randint(1,10**10))
        yield t.finish()


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as temp:
        dst=Path(temp)/'package'
        shutil.copytree(PACKAGE,dst,ignore=shutil.ignore_patterns('build','.sui'))
        with (dst/'sources/position.move').open('a') as f:
            f.write('\n'.join(cases()))
        with (dst/'tests/position_tests.move').open('a') as f:
            f.write((HERE/'native.move.in').read_text())
        r=subprocess.run(['sui','move','test','--path',str(dst)],text=True,
                         stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=300)
        print(r.stdout)
        if r.returncode or 'Total tests: 46; passed: 46; failed: 0' not in r.stdout:
            raise SystemExit('Move scenario suite did not pass')
