"""Build the Booboink bust in headless Blender: meshes, jiggle rig, site/booboink.glb for the web page, .blend and stills.

& "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe" -b --factory-startup -P model/build.py -- [--voxel 0.0025] [--no-render]
"""
import argparse
import sys
import time
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

from booboink import bikini, body, look, rig  # noqa: E402

OUT, WEB = ROOT / "out", ROOT / "site"
CORD_BEVEL_RESOLUTION = 3
# The skin is thinned by edge collapse where neither its shape nor its baked shade changes: the share of the faces
# that stays, and how deep a fully shaded point is pressed in (metres) for the collapse to see shade as shape.
BODY_KEEP, SHADE_RELIEF = 0.3, 0.03


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="build the bust")
    ap.add_argument("--voxel", type=float, default=body.VOXEL)
    ap.add_argument("--samples", type=int, default=look.SAMPLES)
    ap.add_argument("--no-render", action="store_true")
    return ap.parse_args(argv)


def mesh_object(name, verts, faces, material, normals=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.shade_smooth()
    if normals is not None:
        me.normals_split_custom_set_from_vertices(normals.tolist())
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def set_color(me, name, rgb):
    """Per-vertex colour attribute; the GLB carries it as COLOR_0."""
    rgba = np.concatenate([rgb, np.ones((len(rgb), 1))], axis=1)
    me.color_attributes.new(name, "FLOAT_COLOR", "POINT").data.foreach_set("color", rgba.ravel().tolist())


def set_uv(me, uv):
    loops = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", loops)
    me.uv_layers.new(name="weave").data.foreach_set("uv", uv[loops].ravel().tolist())


def skin_shade(verts, normals, contacts):
    """Baked shade in folds and where the bikini touches skin."""
    return body.occlusion(verts, normals) * bikini.contact_shade(verts, contacts)


def body_arrays(voxel, contacts):
    """The skin, thinned out where it is smooth: vertices, triangles, unit normals and baked shade."""
    verts, quads = body.mesh(voxel)
    normals = body.grad(verts)
    relief = SHADE_RELIEF * (1.0 - skin_shade(verts, normals, contacts))
    me = bpy.data.meshes.new("dense")
    me.from_pydata((verts - relief[:, None] * normals).tolist(), [], quads.tolist())
    dense = bpy.data.objects.new("dense", me)
    bpy.context.scene.collection.objects.link(dense)
    dense.modifiers.new("thin", "DECIMATE").ratio = BODY_KEEP
    light = bpy.data.meshes.new_from_object(dense.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(dense)
    bpy.data.meshes.remove(me)
    light.calc_loop_triangles()
    co, faces = np.empty(len(light.vertices) * 3), np.empty(len(light.loop_triangles) * 3, dtype=np.int32)
    light.vertices.foreach_get("co", co)
    light.loop_triangles.foreach_get("vertices", faces)
    bpy.data.meshes.remove(light)
    verts = body.project(co.reshape(-1, 3))
    normals = body.grad(verts)
    return verts, faces.reshape(-1, 3), normals, skin_shade(verts, normals, contacts)


def cup_object(name, side, material):
    """One cup with its fabric coordinates and trim distances, and its corner points."""
    verts, quads, corners, weave, trim, rim = bikini.cup(side)
    ob = mesh_object(name, verts, quads, material)
    set_uv(ob.data, weave)
    set_color(ob.data, "trim", trim)
    solid = ob.modifiers.new("thickness", "SOLIDIFY")
    solid.thickness, solid.offset, solid.use_rim_only = bikini.CUP_THICKNESS, -1.0, True
    return ob, corners, rim


def string_object(name, paths, radii, material):
    """Tubes along the paths, as a mesh so they can carry bone weights."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.use_fill_caps = "3D", bikini.STRING_R, True
    cu.bevel_resolution = CORD_BEVEL_RESOLUTION
    for path, radius in zip(paths, radii):
        sp = cu.splines.new("POLY")
        sp.points.add(len(path) - 1)
        sp.points.foreach_set("co", [c for p in path for c in (*p, 1.0)])
        sp.points.foreach_set("radius", radius.tolist())
    cu.materials.append(material)
    curve = bpy.data.objects.new(name + "_curve", cu)
    bpy.context.scene.collection.objects.link(curve)
    me = bpy.data.meshes.new_from_object(curve.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(curve)
    bpy.data.curves.remove(cu)
    me.name = name
    me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def assemble(voxel):
    """Body, cups and strings in the scene, bound to the rig."""
    cloth = look.fabric()
    left, left_corners, left_rim = cup_object("cup_left", 1, cloth)
    right, right_corners, right_rim = cup_object("cup_right", -1, cloth)
    ties, bands = bikini.strings(left_corners, right_corners)
    t0 = time.time()
    verts, faces, normals, shade = body_arrays(voxel, ties + bands + [left_rim, right_rim])
    print(f"body {len(verts)} verts {len(faces)} triangles {time.time() - t0:.1f} s")
    skin = mesh_object("body", verts, faces, look.skin(), normals)
    tie_cords = string_object("ties", ties, bikini.string_radii(ties, bikini.CENTRE_TIE), cloth)
    band_cords = string_object("bands", bands, bikini.string_radii(bands), cloth)
    set_color(skin.data, "occlusion", np.repeat(shade[:, None], 3, axis=1))

    armature = rig.armature()
    for ob in (skin, left, right):
        rig.bind(ob, armature)
    rig.bind(tie_cords, armature, ties, free=bikini.CENTRE_TIE)
    rig.bind(band_cords, armature, bands)


def export(path):
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_apply=True,
                              export_skins=True, export_animations=False, export_cameras=False, export_lights=False,
                              export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True)
    print("glb", path, f"{path.stat().st_size / 1e6:.1f} MB")


def main():
    args = arguments()
    OUT.mkdir(exist_ok=True)
    WEB.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assemble(args.voxel)
    export(WEB / "booboink.glb")
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "booboink.blend"))
    if not args.no_render:
        for path in look.stills(OUT, args.samples):
            print("render", path)


if __name__ == "__main__":
    main()
