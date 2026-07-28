# fbx2glb.py — конверсия всех FBX из /tmp/shippack в GLB (текстуры вшиваются)
import bpy, os, glob

SRC = r'C:\Users\darkh\AppData\Local\Temp\shippack'
OUT = os.path.join(SRC, 'glb')
os.makedirs(OUT, exist_ok=True)

for fbx in sorted(glob.glob(os.path.join(SRC, '*.fbx'))):
    name = os.path.splitext(os.path.basename(fbx))[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=fbx)
    # текстуры: пробуем найти утерянные в ./Textures по basename
    texdir = os.path.join(SRC, 'Textures')
    for img in bpy.data.images:
        if not img.packed_file and not os.path.exists(bpy.path.abspath(img.filepath)):
            cand = os.path.join(texdir, os.path.basename(img.filepath))
            if os.path.exists(cand):
                img.filepath = cand
                img.reload()
    out = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='AUTO')
    print('OK', name, '->', out)
