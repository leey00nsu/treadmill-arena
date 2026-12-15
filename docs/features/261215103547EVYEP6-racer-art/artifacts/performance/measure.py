import struct,json,hashlib,pathlib,sys
base=pathlib.Path(sys.argv[1])
print('slug,glb_bytes,png_bytes,triangles,glb_sha256,png_sha256')
for f in sorted(base.glob('*.glb')):
 b=f.read_bytes();p=f.with_suffix('.png').read_bytes();j=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
 triangles=0
 for m in j['meshes']:
  for pr in m['primitives']:
   assert pr.get('mode',4)==4
   triangles+=j['accessors'][pr.get('indices',pr['attributes']['POSITION'])]['count']//3
 print(f.stem,len(b),len(p),triangles,hashlib.sha256(b).hexdigest(),hashlib.sha256(p).hexdigest(),sep=',')
