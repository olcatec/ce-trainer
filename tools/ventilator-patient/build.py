"""MakeHuman CC0 mesh and targets -> clothed bedside avatar parts, Blender 5.3."""

import gzip
import os
import sys
from pathlib import Path

import bpy
import numpy as np


def obj(path):
    xyz, tex, polys = [], [], []
    group = ""
    for line in Path(path).read_text().splitlines():
        a = line.split()
        if not a:
            continue
        if a[0] == "v":
            xyz.append(list(map(float, a[1:4])))
        if a[0] == "vt":
            tex.append(list(map(float, a[1:3])))
        if a[0] == "g":
            group = a[1]
        if a[0] == "f":
            pairs = [p.split("/") for p in a[1:]]
            polys.append(
                (group, [int(p[0]) - 1 for p in pairs], [int(p[1]) - 1 for p in pairs])
            )
    return np.array(xyz), np.array(tex), polys


def target(name):
    delta = np.zeros_like(base)
    with gzip.open(name + ".gz", "rt") as stream:
        for row in stream:
            i, *d = row.split()
            delta[int(i)] = d
    return delta


def center(name):
    ids = np.unique([i for g, f, u in faces if g == name for i in f])
    return body[ids].mean(0)


def proxy(name, points):
    # hm08 garments store barycentric coordinates + local offsets.
    lines = Path(name + ".mhclo").read_text().splitlines()
    scale = np.ones(3)
    out = []
    for i, l in enumerate(lines):
        a = l.split()
        if not a:
            continue
        if a[0] == "verts":
            break
        if a[0].endswith("_scale"):
            axis = "xyz".index(a[0][0])
            scale[axis] = abs(
                points[int(a[1]), axis] - points[int(a[2]), axis]
            ) / float(a[3])
    for l in lines[i + 1 :]:
        a = l.split()
        if not a or not a[0].isdecimal():
            break
        if len(a) == 1:
            out.append(points[int(a[0])])
        else:
            out.append(
                np.array(a[3:6], float) @ points[np.array(a[:3], int)]
                + np.array(a[6:9], float) * scale
            )
    return np.array(out)


def mesh(name, points, tex, polygons, keys=None, smooth=False):
    ids = np.unique([i for _, f, u in polygons for i in f])
    lookup = {j: i for i, j in enumerate(ids)}
    coords = points[ids]
    data = bpy.data.meshes.new(name)
    data.from_pydata(coords, [], [[lookup[i] for i in f] for _, f, u in polygons])
    data.update()
    layer = data.uv_layers.new()
    layer.data.foreach_set(
        "uv", tex[[i for _, f, u in polygons for i in u]].astype("f").ravel()
    )
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    poses = {k: val[ids] for k, val in (keys or {}).items()}
    if smooth:
        ob.modifiers.new("Surface", "SUBSURF").levels = 1

        def subdivide(vertices):
            data.vertices.foreach_set("co", vertices.astype("f").ravel())
            data.update()
            dg = bpy.context.evaluated_depsgraph_get()
            return bpy.data.meshes.new_from_object(ob.evaluated_get(dg))

        for k, val in poses.items():
            temp = subdivide(val)
            poses[k] = np.array([v.co[:] for v in temp.vertices])
            bpy.data.meshes.remove(temp)
        high = subdivide(coords)
        ob.modifiers.clear()
        ob.data = high
        bpy.data.meshes.remove(data)
    if poses:
        ob.shape_key_add(name="Basis")
        for k, val in poses.items():
            key = ob.shape_key_add(name=k, from_mix=False)
            key.data.foreach_set("co", val.astype("f").ravel())
    for face in ob.data.polygons:
        face.use_smooth = True
    return ob


def save_map(im, name, alpha=False):
    im.filepath_raw = str(Path(name + (".png" if alpha else ".jpg")).resolve())
    im.file_format = "PNG" if alpha else "JPEG"
    im.save()
    return bpy.data.images.load(im.filepath_raw)


def skin_atlas(sex, polygons, width):
    # Remap only the UV islands actually used by the face, ears, neck and arm.
    im = bpy.data.images.load(
        str(next(Path("skins/middleage_asian_" + sex).glob("*.png")).resolve())
    )
    w, h = im.size
    original = np.empty(w * h * 4, dtype="f")
    im.pixels.foreach_get(original)
    original = original.reshape(h, w, 4)
    out = np.empty((h, w, 4), dtype="f")
    out[:] = [0.62, 0.45, 0.37, 1]
    for _, f, indices in polygons:
        corners = uv[indices] * [w, h]
        x, y = np.maximum(0, corners.min(0).astype(int) - 10)
        x1, y1 = corners.max(0).astype(int) + 11
        out[y:y1, x:x1] = original[y:y1, x:x1]
    bpy.data.images.remove(im)
    atlas = bpy.data.images.new("Diffuse", width=w, height=h, alpha=False)
    atlas.pixels.foreach_set(out.ravel())
    atlas.update()
    atlas.scale(width, width)
    return save_map(atlas, "Diffuse")


def material(ob, name, texture, alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not alpha
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    sampler = nodes.new("ShaderNodeTexImage")
    sampler.image = texture
    links.new(sampler.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.68
    if alpha:
        compare = nodes.new("ShaderNodeMath")
        compare.operation = "GREATER_THAN"
        compare.inputs[1].default_value = 0.31
        links.new(sampler.outputs["Alpha"], compare.inputs[0])
        links.new(compare.outputs[0], shader.inputs["Alpha"])
    ob.data.materials.append(mat)


def unit(vec):
    return vec / np.linalg.norm(vec)


def arm(points):
    wrist = center("joint-l-hand")
    pivot = center("joint-l-elbow")
    z = unit(wrist - pivot)
    y = unit(np.cross(z, center("joint-l-finger-5-1") - center("joint-l-finger-2-1")))
    x = np.cross(y, z)
    arm_length = np.linalg.norm(wrist - pivot)
    lateral, up, length = (
        ((points - pivot) @ np.stack([x, y, z]).T).T * 0.224 / arm_length
    )
    # Relax the spread of the fingers without scaling their thickness.
    # Blend the translation from the knuckles to each fingertip.
    delta = np.zeros_like(lateral)
    for i, move in enumerate((0.022, 0.015, 0, -0.012, -0.014), 1):

        def joint(n, i=i):
            return (
                (center(f"joint-l-finger-{i}-{n}") - pivot)
                @ np.stack([x, y, z]).T
                * 0.224
                / arm_length
            )

        root, tip = joint(1), joint(4)
        t = np.clip((length - root[2] + 0.006) / (tip[2] - root[2] + 0.006), 0, 1)
        line = root[0] + t * (tip[0] - root[0])
        w = 0.025 if i == 1 else 0.014
        delta += move * t * np.exp(-(((lateral - line) / w) ** 4))
    lateral += delta
    # Slight radial deviation, fingers resting on the mattress.
    lateral -= 0.11 * length + 0.13 * np.maximum(0, length - 0.212)
    up += 0.043 * length + 0.20 * np.maximum(0, length - 0.245)
    up -= 0.19 * np.maximum(0, length - 0.318)
    # The proximal edge of the forearm sits inside the gown sleeve at the elbow.
    cuff = np.clip((0.027 - length) / 0.058, 0, 1)
    lateral *= 1 - 0.48 * cuff
    up *= 1 - 0.4 * cuff
    positions = np.stack([0.072 + lateral, -0.222 - length, -0.006 + up], 1)
    mask = (
        (length >= -0.058)
        & (points[:, 0] > pivot[0] - 0.62)
        & (np.abs(lateral) < 0.128)
    )
    return positions, mask


def occlude(objects, parts):
    # Bake soft self-shadow into the glTF COLOR_0 attribute in local space.
    from math import cos, sin, sqrt

    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    positions, triangles = [], []
    for item in objects:
        m = item.data
        offset = len(positions)
        positions.extend(v.co[:] for v in m.vertices)
        triangles.extend(tuple(offset + i for i in f.vertices) for f in m.polygons)
    tree = BVHTree.FromPolygons(positions, triangles)
    samples = []
    for i in range(40):
        t = (i + 0.5) / 40
        phi = i * 2.39996
        samples.append(Vector((sqrt(t) * cos(phi), sqrt(t) * sin(phi), sqrt(1 - t))))
    for part in parts:
        m = part.data
        ao = m.color_attributes.new(name="Occlusion", type="BYTE_COLOR", domain="POINT")
        for v, color in zip(m.vertices, ao.data):
            p = v.co + 0.00016 * v.normal
            rotation = v.normal.to_track_quat("Z", "Y")
            darkness = 0
            for ray in samples:
                d = tree.ray_cast(p, rotation @ ray, 0.042)[3]
                if d is not None:
                    darkness += (1 - d / 0.042) ** 2
            value = max(0.19, 1 - darkness / len(samples) * 0.96)
            color.color = [value, value, value, 1.0]


def strands(piece, image):
    """Short tapered locks along the scalp. Keep clear of transparent UVs."""
    import random
    from math import pi, sin

    from mathutils import Vector

    rng = random.Random(732)
    m = piece.data
    m.calc_loop_triangles()
    triangles = list(m.loop_triangles)
    coords, polys, colors = [], [], []
    pixels = np.empty(image.size[0] * image.size[1] * 4, dtype="f")
    image.pixels.foreach_get(pixels)
    alpha = pixels.reshape(image.size[1], image.size[0], 4)[:, :, 3]
    for tri in rng.choices(triangles, weights=[t.area for t in triangles], k=3600):
        a, b = rng.random(), rng.random()
        if a + b > 1:
            a, b = 1 - a, 1 - b
        weights = (a, b, 1 - a - b)
        s, t = sum(
            (m.uv_layers.active.data[i].uv * w for i, w in zip(tri.loops, weights)),
            Vector((0, 0)),
        )
        if alpha[int((t % 1) * image.size[1]), int((s % 1) * image.size[0])] < 0.72:
            continue
        start = sum(
            (m.vertices[i].co * w for i, w in zip(tri.vertices, weights)), Vector()
        )
        x, y, z = start
        if z < 0.029 and abs(x) < 0.069 or y > 0.053:
            continue
        normal = (start - Vector((0, 0.01, 0.05))).normalized()
        sweep = 1 if x > 0.021 else -1
        guide = Vector(
            (
                sweep * 0.75 + rng.uniform(-0.17, 0.17),
                -0.4 + 0.85 * abs(x) / 0.1,
                -0.55 if z < 0.105 else 0.05,
            )
        )
        direction = guide - normal * normal.dot(guide)
        direction.normalize()
        across = direction.cross(normal).normalized()
        width = rng.uniform(0.00014, 0.00043)
        length = rng.uniform(0.012, 0.033)
        lift = rng.uniform(0.00035, 0.00185)
        wave = rng.uniform(-0.002, 0.002)
        shade = rng.uniform(0.008, 0.055)
        if rng.random() < (0.22 if abs(x) > 0.067 else 0.057):
            shade = rng.uniform(0.10, 0.29)
        for i in range(6):
            u = i / 5
            p = (
                start
                + direction * (length * u)
                + across * (wave * u * u)
                + normal * (0.00022 + lift * sin(u * pi) - 5 * (length * u) ** 2)
            )
            edge = across * (width * (1 - u * 0.93))
            j = len(coords)
            coords.extend([p + edge, p - edge])
            colors.extend([[shade, shade * 0.91, shade * 0.84, 1]] * 2)
            if i:
                polys.append((j - 2, j - 1, j + 1, j))
    data = bpy.data.meshes.new("Strands")
    data.from_pydata(coords, [], polys)
    data.update()
    data.color_attributes.new(
        name="Tint", type="FLOAT_COLOR", domain="POINT"
    ).data.foreach_set("color", np.array(colors, dtype="f").ravel())
    ob = bpy.data.objects.new("Strands", data)
    bpy.context.collection.objects.link(ob)
    mat = bpy.data.materials.new("Fibers")
    mat.diffuse_color = (1, 1, 1, 1)
    mat.roughness = 0.65
    ob.data.materials.append(mat)


def build(sex, lite):
    global body
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = (
        base
        + 0.64 * target("asian-" + sex + "-old")
        + 0.36 * target("asian-" + sex + "-young")
    )
    eye = center("joint-l-eye")
    scale = 0.1 if sex == "male" else 0.106

    def portrait(points):
        x, y, z = ((points - [0, eye[1] - 0.19, eye[2] - 0.689]) * scale).T
        # Neck follows the pillow and joins the collar.
        blend = np.clip((-y - 0.086) / 0.038, 0, 1)
        return np.stack(
            [
                x * (1 - 0.31 * blend),
                -z * (1 - 0.27 * blend) + 0.013 * blend,
                y - 0.051 * blend,
            ],
            1,
        )

    head_mask = (body[:, 1] > eye[1] - 1.43) & (abs(body[:, 0]) < 0.92)
    forearm, arm_mask = arm(body)

    def select(mask):
        return [p for p in faces if p[0] == "body" and all(mask[p[1]])]

    head_polys, arm_polys = select(head_mask), select(arm_mask)
    atlas = skin_atlas(sex, head_polys + arm_polys, 1024 if lite else 3072)
    blink = target("eye-left-closure") + target("eye-right-closure")
    brow = target("eyebrows-left-inner-up") + target("eyebrows-right-inner-up")
    pull = portrait(body)
    x, _, y = pull.T
    ridge = np.exp(
        -(((np.abs(x) - 0.042 - (y + 0.105) * 0.33) / 0.008) ** 2)
        - ((y + 0.118) / 0.041) ** 2
    )
    pull[:, 1] -= 0.006 * ridge
    head = mesh(
        "Face",
        portrait(body),
        uv,
        head_polys,
        {
            "Accessory": pull,
            "Blink": portrait(body + blink * 0.88),
            "Effort": portrait(body + brow * 0.6 + target("mouth-open") * 0.43),
        },
        not lite,
    )
    material(head, "Skin", atlas)
    hand = mesh("Forearm", forearm, uv, arm_polys, smooth=not lite)
    hand.data.materials.append(head.data.materials[0])
    for name, path, size in [
        (
            "Hair",
            "hair/short02/short02" if sex == "male" else "hair/short03/short03",
            512 if lite else 1024,
        ),
        ("Brow", "eyebrows/eyebrow002/eyebrow002", 128 if lite else 256),
    ]:
        _, tex, polys = obj(path + ".obj")
        points = portrait(proxy(path, body))
        if name == "Hair" and sex == "female":
            # Sweep the fringe clear of both eyes and the top mask strap.
            weight = np.clip((-points[:, 1] - 0.038) / 0.045, 0, 1)
            points[:, 2] += (
                0.024 * weight * np.clip((0.115 - points[:, 2]) / 0.07, 0, 1)
            )
            points[:, 1] += 0.003 * weight
        keys = (
            {"Effort": portrait(proxy(path, body + brow * 0.6))}
            if name == "Brow"
            else {}
        )
        piece = mesh(name, points, tex, polys, keys)
        image = bpy.data.images.load(
            str(Path(path + ("_diffuse" if name == "Hair" else "") + ".png").resolve())
        )
        image.scale(size, size)
        material(piece, name, save_map(image, name, True), True)
        if name == "Hair" and not lite:
            strands(piece, image)
    occlude([head], [head])
    occlude([hand], [hand])
    bpy.ops.export_scene.gltf(
        filepath=str((output / (sex + ("-lite" if lite else "") + ".glb")).resolve()),
        export_format="GLB",
        export_texcoords=True,
        export_yup=True,
        export_image_format="AUTO",
        export_vertex_color="ACTIVE",
        export_morph=True,
        export_morph_normal=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_materials="EXPORT",
    )
    print(sex, "lite" if lite else "full")


source, destination = sys.argv[sys.argv.index("--") + 1 :][:2]
output = Path(destination).resolve()
output.mkdir(exist_ok=True, parents=True)
os.chdir(source)
base, uv, faces = obj("base.obj")
for sex in ("male", "female"):
    for lite in (True, False):
        build(sex, lite)
