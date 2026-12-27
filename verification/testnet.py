"""Read-only. Rebuild against the recorded Testnet address and compare with RPC."""
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
M = json.loads((ROOT/'deployments/testnet-2026-12-26.json').read_text())
PKG = M['package']


def run(*args):
    return subprocess.check_output(args, text=True, cwd=ROOT, timeout=100)


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def rpc(*args):
    return json.loads(run('sui', 'client', *args, '--json'))


def compare_functions(path, name, local, live, names):
    def functions(data):
        file = path / (name+'.mv')
        file.write_bytes(data)
        asm = run('sui', 'move', 'disassemble', str(file))
        return {n: re.findall(r'^public(?:\(friend\))? '+n+r'(?:<[^\n]+?>)?\(.*?^}', asm, re.M | re.S)
                for n in names}
    a, b = functions(local), functions(live)
    for n in names:
        require(len(a[n]) == 1 and a[n] == b[n], f'disassembly mismatch {name}::{n}')
    print('Matching function disassemblies', name, ', '.join(names))


def verify(tmp):
    require(M['network'] == 'testnet' and M['chain'] == '4c78adac', 'manifest network')
    require(run('sui','client','active-env').strip() == 'testnet', 'select testnet first')
    chain = run('sui','client','chain-identifier')
    require('Hex: '+M['chain'] in chain, 'chain mismatch')
    print(chain.strip(), run('sui','--version').strip())
    require(M['cli'] in run('sui','--version'), 'compiler drift')
    pub, seal = [rpc('tx-block', M[x]) for x in ('publish','seal')]
    for tx, key in [(pub,'publish'),(seal,'seal')]:
        require(tx['digest'] == tx['effects']['transactionDigest'] == M[key] and
                tx['effects']['status']['status']=='success', key)
        print(key, tx['digest'], 'checkpoint',tx['checkpoint'])
    pool = rpc('object',M['pool'])
    obj = rpc('object',PKG,'--bcs')
    deployed = obj['data']['Package']
    require(obj['previous_transaction']==M['publish'] and obj['owner']=='Immutable' and
            deployed['id']==PKG and deployed['version']==1 and
            list(deployed['module_map'])==['position'], 'package metadata')
    require(pool['objType']==PKG+'::position::Pool' and pool['objectId']==M['pool'] and
            pool['content']['sealed'] is True and pool['content']['treasury']==M['treasury'], 'pool')
    cap = M['deletedUpgradeCap']
    def changed(tx, kind, oid, typ):
        return any(c['type']==kind and c.get('objectId')==oid and c.get('objectType')==typ
                   for c in tx['objectChanges'])
    require(changed(pub,'created',cap,'0x2::package::UpgradeCap') and
            changed(seal,'deleted',cap,'0x2::package::UpgradeCap') and
            changed(pub,'created',M['pool'],pool['objType']) and
            changed(seal,'mutated',M['pool'],pool['objType']), 'object lineage')
    tx = seal['transaction']['data']['transaction']
    require([v['objectId'] for v in tx['inputs']]==[M['pool'],cap] and tx['transactions']==[
        {'MoveCall':{'package':PKG,'module':'position','function':'seal',
                     'arguments':[{'Input':0},{'Input':1}]}}], 'seal inputs')
    print('PASS sealed pool, treasury and UpgradeCap deletion',M['pool'])
    path = tmp/'bound'
    path.mkdir()
    for item in ('Move.toml','Move.lock','sources/position.move'):
        rel='anemone_savings/'+item
        data=(ROOT/rel).read_bytes()
        require(data==subprocess.check_output(['git','show',M['source']+':'+rel],cwd=ROOT),rel)
        (path/item).parent.mkdir(exist_ok=True)
        (path/item).write_bytes(data)
    print('PASS local sources and manifests match',M['source'])
    build = json.loads(run('sui','move','build','--path',str(path),'--dump-bytecode-as-base64','--no-tree-shaking'))
    links = deployed['linkage_table']
    require(set(build['dependencies'])==set(links) and all(k==v['upgraded_id'] for k,v in links.items())
            and pub['transaction']['data']['transaction']['transactions'][0]['Publish']==build['dependencies'],
            'dependency IDs')
    print('PASS dependency IDs, recorded linkage versions',[(int(k,16),v['upgraded_version']) for k,v in links.items()])
    manifest=path/'Move.toml'
    manifest.write_text(manifest.read_text().replace('anemone_savings = "0x0"',f'anemone_savings = "{PKG}"'))
    run('sui','move','build','--path',str(path),'--force')
    out=path/'build/anemone_savings/bytecode_modules'
    local=(out/'position.mv').read_bytes()
    live=bytes(deployed['module_map']['position'])
    require(len(build['modules'])==1 and local==live, 'module mismatch')
    unbound=base64.b64decode(build['modules'][0])
    require(unbound.count(bytes(32))>=1 and len(unbound)==len(live) and
            unbound.replace(bytes(32),bytes.fromhex(PKG[2:]),1)==live, 'unexpected unbound differences')
    print('PASS exact bound bytecode',PKG,len(live),'bytes SHA-256',hashlib.sha256(live).hexdigest())
    selected={'validator':['request_add_stake','request_withdraw_stake'],
              'object':['new','delete','id','id_address','id_to_address','uid_to_inner'],
              'coin':['value','from_balance','into_balance']}
    for address,dep in [('0x3','SuiSystem'),('0x2','Sui')]:
        system=rpc('object',address,'--bcs')['data']['Package']
        require(int(system['id'],16)==int(address,16), 'framework id')
        modules=system['module_map']
        files={p.stem:p.read_bytes() for p in (out/'dependencies'/dep).glob('*.mv')}
        diff=sorted(n for n in set(modules)|set(files) if n not in files or n not in modules or
                    files[n]!=bytes(modules[n]))
        print(dep,'live version',system['version'],'different or absent modules',diff)
        required={'staking_pool','sui_system','sui_system_state_inner','validator_set'} if dep=='SuiSystem' else {
            'transfer','balance','dynamic_field','tx_context','package'}
        require(required <= set(files)-set(diff), 'core dependency drift')
        for n,names in selected.items():
            if n in files and n in diff:
                compare_functions(tmp,n,files[n],bytes(modules[n]),names)
    print('PASS selected dependency checks only')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d:
        verify(Path(d))
