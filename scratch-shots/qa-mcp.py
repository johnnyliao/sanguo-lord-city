import subprocess as sp,json,sys,os,threading
p=sp.Popen(["cmd.exe","/c",os.environ['LOCALAPPDATA']+r"\Roblox\mcp.bat"],stdin=sp.PIPE,stdout=sp.PIPE,encoding="utf8")
def rpc(method,params,i=1):
    data=dict(jsonrpc='2.0',method=method,params=params)
    if i:data['id']=i
    print(json.dumps(data),file=p.stdin,flush=True)
    if i:
        while line:=p.stdout.readline():
            r=json.loads(line)
            if r.get('id')==i:return r.get('result',r)
def call(name,**kw):
    return rpc("tools/call",dict(name=name,arguments=kw),3)
rpc("initialize",dict(protocolVersion='2025-03-26',capabilities={},clientInfo=dict(name='qa',version='1')))
rpc("notifications/initialized",{},0)
ls=call('list_roblox_studios')
print(ls,flush=True)
if len(sys.argv)==1:
    tools=rpc('tools/list',{},2)['tools']
    print([t['name'] for t in tools])
    for t in tools:
        if t['name'] in ['execute_luau','generate_mesh','set_active_studio']:print(t)
else:
    exec(open(sys.argv[1],encoding='utf-8-sig').read())
p.stdin.close()
