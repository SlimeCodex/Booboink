"""Jiggle rig: a fixed root bone, a bone per breast with a tip bone on it, and the weights that bind meshes to them."""
import bpy
import numpy as np

from . import body

# the page finds the breast bones and their tip bones by these names
BONES = ("root", "breast_L", "breast_R", "tip_L", "tip_R")
BONE_LENGTH = 0.05
# how far along the breast axis the tip bone starts
TIP_HEAD = 0.045
# half width of the band on the midline where weight passes from one side to the other
MIDLINE_BLEND = 0.008


def armature():
    """Armature object with a fixed root, one bone at each breast centre and a tip bone further along its axis."""
    arm = bpy.data.armatures.new("rig")
    ob = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    root = arm.edit_bones.new(BONES[0])
    root.head, root.tail = (0.0, body.Y_BACK, 0.0), (0.0, body.Y_BACK, BONE_LENGTH)
    for name, tip_name, side in ((BONES[1], BONES[3], 1), (BONES[2], BONES[4], -1)):
        centre, axis = body.breast_centre(side), body.breast_axes(side)[0]
        bone, tip = arm.edit_bones.new(name), arm.edit_bones.new(tip_name)
        bone.head, bone.tail = centre.tolist(), (centre + axis * BONE_LENGTH).tolist()
        tip.head, tip.tail = (centre + axis * TIP_HEAD).tolist(), (centre + axis * (TIP_HEAD + BONE_LENGTH)).tolist()
        bone.parent, tip.parent = root, bone
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def skin_weights(p):
    """Weights (N, 4) of points for the bones after the root, from where the skin under them sits.

    A breast's weight is split at the midline, and shared between its bone and its tip bone by depth, so the tip
    bone moves nothing at the rim of the mound.
    """
    p = p - body.sdf(p)[:, None] * body.grad(p)
    left = body.smoothstep(-MIDLINE_BLEND, MIDLINE_BLEND, p[:, 0])
    whole = [body.jiggle_weight(p, 1) * left, body.jiggle_weight(p, -1) * (1.0 - left)]
    tips = [w * body.tip_share(p, side) for w, side in zip(whole, (1, -1))]
    return np.stack([whole[0] - tips[0], whole[1] - tips[1], *tips], axis=1)


def string_weights(p, paths, free):
    """Each ring of a string takes the weights of its path sample, so the tube keeps its section.

    The path at index free hangs in the air, so it runs straight between its ends; the others lie on the skin and
    follow it, or they would cut through it.
    """
    rows = []
    for i, path in enumerate(paths):
        w = skin_weights(path)
        if i == free:
            s = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
            w = w[0] + (w[-1] - w[0]) * (s / s[-1])[:, None]
            # between its ends it would hang on five bones, and the exported file allows a vertex four
            w = np.hstack([w[:, :2] + w[:, 2:], np.zeros_like(w[:, 2:])])
        rows.append(w)
    index, _ = body.nearest(p, np.vstack(paths))
    return np.vstack(rows)[index]


def bind(ob, rig, paths=None, free=None):
    """Bind an object to the rig: skin and cloth follow the skin under them, strings follow their paths."""
    p = np.array([v.co for v in ob.data.vertices], dtype=np.float64)
    w = skin_weights(p) if paths is None else string_weights(p, paths, free)
    for name, weights in zip(BONES, np.column_stack([1.0 - w.sum(axis=1), w]).T):
        group = ob.vertex_groups.new(name=name)
        for i, value in enumerate(weights.tolist()):
            group.add((i,), value, "REPLACE")
    ob.parent = rig
    ob.modifiers.new("rig", "ARMATURE").object = rig
