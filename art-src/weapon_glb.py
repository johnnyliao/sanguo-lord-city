import json,struct

def export(filename,parts,png):
    blob=bytearray()
    views=[]; access=[]
    def append(data):
        views.append(dict(buffer=0,byteOffset=len(blob),byteLength=len(data)))
        blob.extend(data)
        blob.extend(bytes(-len(blob)%4))
    g=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=list(range(len(parts))))],
           nodes=[],meshes=[],materials=[dict(doubleSided=True,pbrMetallicRoughness=dict(
               baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=.72))],
           textures=[dict(source=0)],images=[dict(mimeType='image/png')],
           buffers=[{}],bufferViews=views,accessors=access)
    for i,(name,arrays) in enumerate(parts):
        g['nodes'].append(dict(name=name,mesh=i))
        g['meshes'].append(dict(name=name,primitives=[dict(attributes=dict(POSITION=i*3,NORMAL=i*3+1,TEXCOORD_0=i*3+2),material=0)]))
        for arr in arrays:
            dim=len(arr[0])
            access.append(dict(bufferView=len(views),componentType=5126,count=len(arr),type='VEC'+str(dim),min=list(map(min,zip(*arr))),max=list(map(max,zip(*arr)))))
            append(b''.join(struct.pack('<'+'f'*dim,*v) for v in arr))
    g['images'][0]['bufferView']=len(views)
    append(png.read_bytes())
    g['buffers'][0]['byteLength']=len(blob)
    header=json.dumps(g).encode()
    header+=b' '*(-len(header)%4)
    png.with_name(filename+'.glb').write_bytes(struct.pack('<4s4I',b'glTF',2,28+len(header)+len(blob),len(header),0x4e4f534a)+header+struct.pack('<I4s',len(blob),b'BIN\0')+blob)
