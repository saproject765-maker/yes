"""Blender export worker for Studio HQ's three built-in models."""

import math
import sys

import bpy


def material(name, color, metal=0.15):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = 0.23
    return mat


def shape(name, vertices, faces, mats, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for mat in mats:
        mesh.materials.append(mat)
    for i, face in enumerate(mesh.polygons):
        face.material_index = i % len(mats)
    if bevel:
        edge = obj.modifiers.new("Soft edge", "BEVEL")
        edge.width = bevel
        edge.segments = 3


def extrude(name, outline, low, high, mat, bevel):
    n = len(outline)
    vertices = [(x, y, z) for z in (low, high) for x, y in outline]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    for i in range(n):
        j = (i+1) % n
        faces.append((i, j, j+n, i+n))
    shape(name, vertices, faces, [mat], bevel)


def ring(n, radius):
    return [(radius * math.cos(math.tau*i/n), radius * math.sin(math.tau*i/n)) for i in range(n)]


preset, output = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
if preset == "gem":
    verts = [(x, y, 0.15) for x, y in ring(8, 1)] + [(x, y, 0.57) for x, y in ring(8, 0.6)]
    verts.append((0, 0, -1))
    faces = [tuple(range(8, 16))]
    for i in range(8):
        j = (i+1) % 8
        faces.extend([(i, j, j+8), (i, j+8, i+8), (i, 16, j)])
    shape("Brilliant", verts, faces, [
        material("Ice", (.14, .89, 1)), material("Azure", (.03, .36, .95)),
        material("Cyan", (.02, .73, .9)), material("Indigo", (.12, .06, .58))])
elif preset == "heart":
    outline = []
    for i in range(48):
        t = -math.tau*i/48
        x = math.sin(t)**3
        y = (13*math.cos(t)-5*math.cos(2*t)-2*math.cos(3*t)-math.cos(4*t))/16
        outline.append((x, y))
    extrude("Heart", outline, -.18, .18, material("Cherry", (.88, .045, .11)), .07)
elif preset == "coin":
    bright = material("Gold", (1, .52, .065), .73)
    extrude("Coin", ring(48, 1), -.14, .14, bright, .045)
    extrude("Inset", ring(48, .83), -.155, .155, material("Amber", (.81, .26, .012), .62), .02)
    star = [(x*r, y*r) for i, (x, y) in enumerate(ring(10, .68)) for r in [.5 if i % 2 else 1]]
    extrude("Star", star, -.2, .2, bright, .02)
else:
    raise ValueError("Unknown model")

result = bpy.ops.export_scene.gltf(filepath=output, export_format="GLB", export_apply=True)
if "FINISHED" not in result:
    raise RuntimeError("GLB export failed")
