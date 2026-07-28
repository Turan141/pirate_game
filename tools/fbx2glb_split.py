# fbx2glb_split.py — каждый корабль из FBX в отдельный GLB (текстуры вшиваются)
import bpy, os, glob

SRC = r'C:\Users\darkh\AppData\Local\Temp\shippack'
OUT = os.path.join(SRC, 'glb_one')
os.makedirs(OUT, exist_ok=True)

for fbx in sorted(glob.glob(os.path.join(SRC, '*.fbx'))):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=fbx)
    texdir = os.path.join(SRC, 'Textures')
    for img in bpy.data.images:
        if not img.packed_file and not os.path.exists(bpy.path.abspath(img.filepath)):
            cand = os.path.join(texdir, os.path.basename(img.filepath))
            if os.path.exists(cand):
                img.filepath = cand
                img.reload()
    # FBX-материалы приходят с alpha → glTF пишет BLEND (прозрачные корабли). Форсим OPAQUE.
    for mat in bpy.data.materials:
        for attr, val in (('surface_render_method', 'DITHERED'), ('blend_method', 'OPAQUE')):
            if hasattr(mat, attr):
                try: setattr(mat, attr, val)
                except TypeError: pass
        if mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    for inp in node.inputs:
                        if inp.name == 'Alpha':
                            for link in list(inp.links):
                                mat.node_tree.links.remove(link)
                            inp.default_value = 1.0
    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    for o in roots:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        out = os.path.join(OUT, o.name.replace(' ', '_') + '.glb')
        bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True)
        print('OK', o.name)
