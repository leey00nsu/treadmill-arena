"""아케이드 레이서 원본. Blender 5.4.0 Alpha (745ab9a3e3c5)
blender -b --factory-startup --python-exit-code 1 --python scripts/prepare-arcade-racers.py
"""

import itertools
import json
import struct
import tempfile
import zlib
from contextlib import contextmanager
from functools import cache
from math import cos, pi, radians, sin, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public/racers/arcade-v2"
HULLS = ROOT / "src/entities/racer/arcade-colliders.json"


# 모든 형상은 Z가 위쪽, -Y가 앞쪽이다. 각 면의 모서리에 색을 주어
# 무늬와 면 사이의 경계를 보존하고 하나의 메쉬로 내보낸다.
class Model:
    def __init__(self):
        self.transform = Matrix.Identity(4)
        self.vertices = {}
        self.faces = []
        self.colors = []

    @contextmanager
    def frame(self, origin, angle=0, axis="Z"):
        previous = self.transform
        self.transform = previous @ Matrix.Translation(origin) @ Matrix.Rotation(radians(angle), 4, axis)
        try:
            yield
        finally:
            self.transform = previous

    def face(self, points, color):
        indices = []
        for point in points:
            xyz = tuple(self.transform @ Vector(point))
            indices.append(self.vertices.setdefault(xyz, len(self.vertices)))
        self.faces.append(indices)
        self.colors.append(color)

    def bridge(self, lower, upper, color, closed=True):
        for i in range(len(lower) - (0 if closed else 1)):
            j = (i + 1) % len(lower)
            self.face([lower[i], lower[j], upper[j], upper[i]], color(i) if callable(color) else color)

    def loft(self, rings, sides, bottom=None, top=None):
        if bottom:
            self.face(rings[0][::-1], bottom)
        for i, (a, b) in enumerate(itertools.pairwise(rings)):
            self.bridge(a, b, sides[i] if isinstance(sides, list) else sides)
        if top:
            self.face(rings[-1], top)

    def lathe(self, profile, n, sides, bottom=None, top=None):
        self.loft([circle(z, r, n) for z, r in profile], sides, bottom, top)

    def box(self, center, size, color, bevel=0):
        x, y, z = center
        w, d, h = size
        b = bevel
        with self.frame((x, y, z)):
            profile = [(-h / 2, 0), (h / 2, 0)]
            if b:
                profile = [(-h / 2, b * 0.6), (-h / 2 + b, 0), (h / 2 - b, 0), (h / 2, b * 0.6)]
            self.loft([rect(z, w - 2 * t, d - 2 * t, b - t) for z, t in profile], color, color, color)

    def ellipsoid(self, center, radii, color, n=16, steps=9):
        rings = []
        for i in range(1, steps):
            a = pi * (i / steps - 0.5)
            rings.append(
                [
                    (x * radii[0] + center[0], y * radii[1] + center[1], z * radii[2] + center[2])
                    for x, y, z in circle(sin(a), cos(a), n)
                ]
            )
        self.loft(rings, color, color, color)


def circle(z, r, n):
    return [(r * sin(tau * (i - 0.5) / n), -r * cos(tau * (i - 0.5) / n), z) for i in range(n)]


def rect(z, w, d, b=0):
    x, y = w / 2, d / 2
    if not b:
        return [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    return [
        (-x + b, -y, z),
        (x - b, -y, z),
        (x, -y + b, z),
        (x, y - b, z),
        (x - b, y, z),
        (-x + b, y, z),
        (-x, y - b, z),
        (-x, -y + b, z),
    ]


def bounds(points):
    return [Vector(f(axis) for axis in zip(*points)) for f in (min, max)]


def hull(points):
    # 고정된 방향만 표본으로 삼으면 비스듬히 착지할 때 곡면과 얇은 끝이 빠진다.
    # 전체 메쉬로 볼록 껍질을 만든 뒤 외곽 면에 쓰인 실제 정점만 Y-up으로 저장한다.
    mesh = bmesh.new()
    try:
        for point in points:
            mesh.verts.new(point)
        bmesh.ops.convex_hull(mesh, input=list(mesh.verts))
        if mesh.calc_volume() <= 0:
            raise ValueError("부피가 없는 충돌체")
        return sorted({
            tuple(round(v, 7) or 0 for v in (vert.co.x, vert.co.z, -vert.co.y))
            for vert in mesh.verts if vert.link_faces
        })
    finally:
        mesh.free()


@cache
def rgb(code):
    return (*(v / 255 for v in bytes.fromhex(code)), 1)


def make_mesh(name, model, length):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(list(model.vertices), [], model.faces)
    if mesh.validate():
        raise ValueError(name)
    low, high = bounds(list(model.vertices))
    mesh.transform(Matrix.Scale(length / max(high - low), 4) @ Matrix.Translation(-(low + high) / 2))
    colors = mesh.color_attributes.new("Paint", "FLOAT_COLOR", "CORNER")
    for poly, code in zip(mesh.polygons, model.colors, strict=True):
        for i in poly.loop_indices:
            # 기존 Three.js 로더가 sRGB → 선형 변환을 직접 수행한다.
            colors.data[i].color = rgb(code)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    # 재질 생략 시 GLTFLoader의 기본 금속성(1) 때문에 아래쪽이 검게 꺼진다.
    surface = bpy.data.materials.new("Arcade")
    material = surface.node_tree.nodes.get("Principled BSDF")
    material.inputs["Base Color"].default_value = (0.64, 0.64, 0.64, 1)
    material.inputs["Metallic"].default_value = 0.15
    material.inputs["Roughness"].default_value = 0.52
    surface.use_backface_culling = True
    mesh.materials.append(surface)
    bpy.ops.export_scene.gltf(
        filepath=str(PUBLIC / f"{name}.glb"),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=False,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_animations=False,
    )
    mesh.materials.clear()
    for item in colors.data:
        item.color_srgb = item.color
    return mesh


def save_icon(source, path, size):
    # 무압축 TGA의 BGRA 행을 뒤집고 각 픽셀을 정수 배로 복제한다.
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    data = source.read_bytes()
    assert data[2] == 2 and data[16] == 32 and 384 % size == 0
    start = 18 + data[0]
    scale = 384 // size
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            offset = start + 4 * (y * size + x)
            b, g, r, a = data[offset : offset + 4]
            row.extend(bytes((r, g, b, a) if a else (0, 0, 0, 0)) * scale)
        rows.append(row * scale)
    if not data[17] & 32:
        rows.reverse()
    header = struct.pack(">2I5B", 384, 384, 8, 6, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"".join(rows), 9))
        + chunk(b"IEND", b"")
    )


def render(mesh, yaw, elevation, coverage, roughness):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 128
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 1
    scene.cycles.sample_clamp_indirect = 1.2
    scene.cycles.filter_width = 0.34
    scene.render.film_transparent = True
    scene.render.dither_intensity = 0
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = scene.render.resolution_y = size = 192
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (0.18, 0.125, 0.16)

    paint = bpy.data.materials.new("Enamel")
    nodes = paint.node_tree.nodes
    pigment = nodes.new("ShaderNodeVertexColor")
    pigment.layer_name = "Paint"
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Specular IOR Level"].default_value = 0.14 if mesh.name == "rubber-duck" else 0.29
    paint.node_tree.links.new(pigment.outputs["Color"], shader.inputs["Base Color"])
    paint.node_tree.links.new(pigment.outputs["Color"], shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 0.225
    mesh.materials.append(paint)

    # 투영한 정점의 경계로 구도를 정해 비대칭 모델도 아이콘의 한가운데에 둔다.
    az, el = radians(yaw), radians(elevation)
    view = Vector((sin(az) * cos(el), -cos(az) * cos(el), sin(el)))
    orientation = view.to_track_quat("Z", "Y")
    lo, hi = bounds([orientation.inverted() @ v.co for v in mesh.vertices])
    bpy.ops.object.camera_add(
        location=view * 4 + orientation @ ((lo + hi) / 2), rotation=orientation.to_euler()
    )
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = max((hi - lo)[:2]) / coverage

    for direction, power, tint in [
        ((-1, 1.25, 1.2), 3.72, (1, 0.94, 0.84)),
        ((-0.2, -1, 0.5), 0.31, (1, 0.35, 0.1)),
        ((0.4, -0.09, 1), 0.49, (0.85, 0.89, 1)),
        ((0.45, 1, -1.5), 0.67, (1, 0.96, 0.9)),
    ]:
        aim = orientation @ Vector(direction)
        bpy.ops.object.light_add(type="SUN", rotation=aim.to_track_quat("Z", "Y").to_euler())
        light = bpy.context.object.data
        light.energy, light.color, light.angle = power, tint, 0.10

    scene.render.image_settings.file_format = "TARGA_RAW"
    scene.render.image_settings.color_mode = "RGBA"
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "render.tga"
        scene.render.filepath = str(file)
        bpy.ops.render.render(write_still=True)
        save_icon(file, PUBLIC / f"{mesh.name}.png", size)


def watermelon(m):
    rings = []
    for j, twist in enumerate(
        [0, 0.02, -0.03, 0.04, 0.01, -0.05, 0.035, 0.085, -0.015, -0.04, 0.03, -0.03, 0.01]
    ):
        a = (j - 6) * pi / 14
        ring = []
        for i in range(20):
            t = tau * (i - 0.5) / 20 + twist + 0.04 * sin(i * 4 + j * 1.3)
            ring.append((cos(a) * sin(t), -cos(a) * cos(t), sin(a) * 0.96))
        rings.append(ring)
    m.loft(rings, lambda i: "38BB14" if i % 2 == 0 else "004021", "164E14", "41880F")
    # 꼭지의 줄기를 갈수록 가늘게 꺾는다.
    stalk = []
    for x, z, tilt, r in [
        (0, 0.94, 0, 0.104),
        (0.035, 1.10, 22, 0.083),
        (0.10, 1.2, 54, 0.069),
        (0.26, 1.27, 83, 0.055),
        (0.39, 1.28, 99, 0.042),
    ]:
        stalk.append(
            [(x + u * cos(radians(tilt)), v, z - u * sin(radians(tilt))) for u, v, _ in circle(0, r, 6)]
        )
    m.loft(stalk, ["739604", "87AF0B", "98BB19", "8EAC09"], "537706", "55620B")


def egg(m):
    with m.frame((0, 0, 0), 5, "Y"):
        rings = [
            circle(z, r, 16)
            for z, r in [
                (-1, 0.20),
                (-0.93, 0.40),
                (-0.78, 0.605),
                (-0.55, 0.746),
                (-0.28, 0.798),
                (-0.02, 0.78),
                (0.26, 0.72),
                (0.51, 0.607),
                (0.73, 0.459),
                (0.90, 0.286),
                (1, 0.115),
            ]
        ]
        m.loft(rings, "FFAA70", "EA844F", "FFB277")
        # 각 조각 위에 작은 껍질 반점을 배치한다.
        for i, j, u, v, w in [
            (-2, 4, 0.47, 0.64, 0.23),
            (-1, 4, 0.71, 0.24, 0.20),
            (-2, 3, 0.72, 0.51, 0.29),
            (1, 6, 0.28, 0.24, 0.21),
            (1, 5, 0.42, 0.85, 0.19),
            (1, 6, 0.72, 0.91, 0.26),
            (2, 6, 0.61, 0.42, 0.24),
            (6, 3, 0.63, 0.7, 0.26),
            (7, 4, 0.5, 0.34, 0.25),
            (8, 6, 0.5, 0.5, 0.28),
            (-5, 7, 0.33, 0.56, 0.23),
        ]:

            def point(a, b, i=i, j=j):
                p, q = (Vector(r[i]).lerp(Vector(r[i + 1]), a) for r in rings[j : j + 2])
                return p.lerp(q, b) * 1.005

            m.face(
                [
                    point(u + dx * w, v + dy * w)
                    for dx, dy in [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)]
                ],
                "DE723D",
            )


def tennis(m):
    m.ellipsoid((0, 0, 0), (1, 1, 1), "CBFC00", 22, 14)
    # 솔기의 중심선을 구 위에서 보간하고 접선에 수직인 폭을 유지한다.
    path = [
        (-1, 0, -0.12),
        (-0.78, -0.5, -0.37),
        (-0.5, -0.76, -0.42),
        (-0.18, -0.98, -0.29),
        (0.015, -1, 0.14),
        (0.25, -0.86, 0.44),
        (0.60, -0.59, 0.55),
        (0.85, -0.3, 0.46),
        (0.96, 0, 0.30),
        (1, 0.19, 0.06),
        (0.96, 0, -0.23),
        (0.77, -0.55, -0.31),
        (0.41, -0.75, -0.43),
        (0.18, -0.5, -0.84),
        (0, 0, -1),
        (0.32, 0.51, -0.79),
        (0.66, 0.73, -0.21),
        (0.53, 0.79, 0.33),
        (0.24, 0.91, 0.42),
        (-0.16, 0.98, 0.18),
        (-0.43, 0.90, -0.19),
        (-0.65, 0.69, -0.32),
        (-0.9, 0.42, -0.25),
    ]
    points = [Vector(p).normalized() for p in path]
    line = []
    for i in range(len(points)):
        a, b, c, d = [points[(i + j) % len(points)] for j in (-1, 0, 1, 2)]
        for t in (0, 1 / 3, 2 / 3):
            v = (
                2 * b
                + (c - a) * t
                + (2 * a - 5 * b + 4 * c - d) * t * t
                + (3 * b - 3 * c + d - a) * t * t * t
            )
            line.append(v.normalized())
    left, right = [], []
    for i, v in enumerate(line):
        tangent = line[(i + 1) % len(line)] - line[i - 1]
        delta = v.cross(tangent).normalized() * 0.076
        left.append(v * 1.005 - delta)
        right.append(v * 1.005 + delta)
    m.bridge(left, right, "FFF4E8")


def label(m, n, radius, pixels, step, z, palette):
    # 픽셀 무늬의 같은 색 가로줄을 묶고 캔과 종이컵의 다각형 경계에서 나눈다.
    for j, row in enumerate(pixels):
        start = 0
        for code, segment in itertools.groupby(row):
            end = start + len(list(segment))
            if code in palette:
                left, right = ((i - len(row) / 2) * step for i in (start, end))
                for i in range(-n // 4, n // 4):
                    a, b = tau * (i - 0.5) / n, tau * (i + 0.5) / n
                    x0, x1 = max(a, left), min(b, right)
                    if x0 >= x1:
                        continue

                    def point(x, y, a=a, b=b):
                        r = radius(y) + 0.004
                        f = (x - a) / (b - a)
                        return (r * ((1 - f) * sin(a) + f * sin(b)), -r * ((1 - f) * cos(a) + f * cos(b)), y)

                    t = z - j * step
                    m.face(
                        [point(x0, t - step), point(x1, t - step), point(x1, t), point(x0, t)], palette[code]
                    )
            start = end


def cola(m):
    red, metal = "EB001B", "D4D6E7"
    m.lathe(
        [
            (-1.35, 0.76),
            (-1.28, 0.81),
            (-1.17, 0.87),
            (-1.04, 1),
            (0.87, 1),
            (0.90, 0.98),
            (1.10, 0.81),
            (1.14, 0.81),
            (1.17, 0.875),
            (1.285, 0.835),
            (1.30, 0.81),
            (1.30, 0.74),
            (1.275, 0.72),
            (1.19, 0.72),
            (1.18, 0.69),
        ],
        18,
        [
            "9395A8",
            metal,
            "C2C4D8",
            red,
            "FF1726",
            red,
            "B40221",
            "9D9CAB",
            metal,
            "F5F5FD",
            "E6E8F6",
            "A4A7BB",
            "686880",
            "A9A7C2",
        ],
        "9195A8",
        "A9A9C2",
    )
    bolt = [
        ".......###.",
        "......###..",
        ".....####..",
        "....####...",
        "...####....",
        "..####.....",
        ".##########",
        "##########.",
        "....#####..",
        "...#####...",
        "...####....",
        "..####.....",
        "..###......",
        ".###.......",
        ".##........",
        ".#.........",
    ]
    for angle in (0, 180):
        with m.frame((0, 0, 0), angle):
            label(m, 18, lambda z: 1, bolt, 0.107, 0.784, {"#": "FFF0CD"})
    with m.frame((0, -0.29, 1.187)):
        m.lathe([(0, 0.28), (0.012, 0.28)], 12, "585569", None, "383749")
    with m.frame((0.025, -0.24, 1.21), -24), m.frame((0, 0, 0), 23, "X"):
        for x in (-0.167, 0.167):
            m.box((x, 0.37, 0.04), (0.08, 0.78, 0.078), metal, 0.012)
        for y in (0, 0.35, 0.74):
            m.box((0, y, 0.04), (0.307, 0.09, 0.078), metal, 0.012)


def tape(m):
    blue, core = "007AFF", "F5CC96"
    # 축을 따라 안쪽 심까지 돌아오는 단면으로 양쪽에서 뚫린 롤을 만든다.
    with m.frame((0, 0, 0), 90, "Y"):
        profile = [
            (-0.46, 0.66),
            (-0.46, 0.73),
            (-0.46, 0.97),
            (-0.43, 1),
            (0.43, 1),
            (0.46, 0.97),
            (0.46, 0.92),
            (0.46, 0.89),
            (0.46, 0.82),
            (0.46, 0.80),
            (0.46, 0.73),
            (0.46, 0.66),
            (0.43, 0.63),
            (-0.43, 0.63),
            (-0.46, 0.66),
        ]
        m.lathe(
            profile,
            28,
            [
                core,
                "005BC7",
                blue,
                lambda i: "50C6FF" if i in (23, 24) else blue,
                "0072EC",
                "025FC9",
                "0056BE",
                "005DC3",
                "0051B1",
                "005EC4",
                core,
                "FFE0AD",
                "E9BA8B",
                core,
            ],
        )
    # 풀린 조각은 원통의 접선에서 시작해 끝으로 갈수록 바깥으로 말린다.
    rows = []
    for y, z in [
        (-0.962, 0.24),
        (-0.998, 0),
        (-1.025, -0.29),
        (-1.13, -0.51),
        (-1.32, -0.69),
        (-1.59, -0.76),
    ]:
        rows.append(
            [(-0.43, y, z), (0.43, y, z), (0.43, y + 0.018, z + 0.025), (-0.43, y + 0.018, z + 0.025)]
        )
    m.loft([r[::-1] for r in rows], [blue, blue, "0085FF", "009BFF", "00B2FF"], "007AEE", "61DFFF")
    for i in range(8):
        x = -0.43 + i * 0.1075
        m.face([(x, -1.59, -0.735), (x + 0.054, -1.69, -0.76), (x + 0.1075, -1.59, -0.735)], "33CCFF")


def noodles(m):
    ivory, red, gold = "FFE7BD", "EE1F26", "E4990B"
    profile = [
        (-1, 0.68),
        (-0.925, 0.68),
        (-0.86, 0.71),
        (0.75, 0.978),
        (0.805, 0.982),
        (0.84, 1.035),
        (0.925, 1.035),
        (0.955, 1.06),
        (1.01, 1.06),
        (1.04, 1.015),
    ]
    m.lathe(
        profile, 20, ["F2D5A9", ivory, ivory, "D6AD87", "FFDDAB", ivory, red, "CD061C", red], "D6AD85", red
    )

    def radius(z):
        return 0.71 + (z + 0.86) * 0.268 / 1.61

    def trim(z, h, color):
        m.lathe([(v, radius(v) + 0.003) for v in (z - h, z)], 20, color)

    trim(0.64, 0.065, red)
    trim(-0.60, 0.055, red)
    trim(-0.754, 0.055, red)
    for i in range(20):
        with m.frame((0, 0, 0), 18 * i):
            label(m, 20, radius, ["ggggg", "g...g", "g.ggg"], 0.053, 0.571, {"g": gold})
            if i % 10 in (0, 1, 9):
                label(
                    m,
                    20,
                    lambda z: radius(z) + 0.004,
                    ["ggggg", "g...g", "g.ggg", "g....", "ggggg"],
                    0.052,
                    -0.559,
                    {"g": gold, ".": ivory},
                )
    chili = [
        "..............ggg",
        ".............gg..",
        "..........gg.g...",
        "........rrrggg...",
        ".......rrhhrrgg..",
        "......rrhrrrrd.g.",
        ".....rhrrrrrdd...",
        ".....rhrrrrrdd...",
        "....rhrrrrrdd....",
        "...rhrrrrrdd.....",
        "...rhrrrrdd......",
        "r.rrrrrrdd.......",
        ".rrrrrddd........",
        "..dddd...........",
    ]
    for angle in (0, 180):
        with m.frame((0, 0, 0), angle):
            label(
                m,
                20,
                radius,
                chili,
                0.062,
                0.377,
                {"g": "146123", "d": "B40014", "r": "F30817", "h": "FF6653"},
            )
    m.lathe([(1.042, 0.94), (1.042, 0.89)], 20, gold)
    for i in range(20):
        with m.frame((0, 0, 0), i * 18):
            m.face(
                [
                    (-0.12, -0.916, 1.043),
                    (-0.07, -0.916, 1.043),
                    (-0.07, -0.70, 1.043),
                    (-0.12, -0.70, 1.043),
                ],
                gold,
            )
            m.face(
                [(-0.07, -0.755, 1.043), (0.09, -0.755, 1.043), (0.09, -0.70, 1.043), (-0.07, -0.70, 1.043)],
                gold,
            )
            m.face(
                [
                    (0.042, -0.842, 1.043),
                    (0.09, -0.842, 1.043),
                    (0.09, -0.755, 1.043),
                    (0.042, -0.755, 1.043),
                ],
                gold,
            )
    with m.frame((0, 0, 0), 36):
        m.loft(
            [
                [(-w, y, z), (-w, y, z - 0.025), (w, y, z - 0.025), (w, y, z)]
                for y, z, w in [(-0.96, 1.043, 0.40), (-1.12, 1.002, 0.24), (-1.157, 0.78, 0.08)]
            ],
            ["E8EEFC", "C8CDDB"],
            "DFE1EE",
            "CDCDDE",
        )


def brick(m):
    clay, edge = "C94E20", "ED6B34"

    # 틀 모양의 앞뒷면을 세 구역으로 나누고 구멍마다 네 내벽을 잇는다.
    def panel(x, y, w, h):
        return [(x - w, y, -h), (x + w, y, -h), (x + w, y, h), (x - w, y, h)]

    for x in (-0.87, 0, 0.87):
        openings = []
        for side in (-1, 1):
            y = 0.56 * side
            outer = panel(x, y, 0.435, 0.62)
            for i, point in enumerate(outer):
                u, v, w = point
                if abs(u) > 1.3:
                    outer[i] = (1.42 if u > 0 else -1.42, v, w)
            rim = panel(x, y, 0.303, 0.356)
            inside = panel(x, 0.512 * side, 0.27, 0.317)
            if side > 0:
                outer.reverse()
                rim.reverse()
                inside.reverse()
            m.bridge(outer, rim, clay)
            m.bridge(rim, inside, edge)
            openings.append(inside)
        middle = panel(x, 0, 0.27, 0.317)
        m.bridge(openings[0], middle, "9F3D1B")
        m.bridge(middle, openings[1][::-1], "692511")
    base = panel(0, 0, 1.42, 0.62)
    a = [(x, -0.56, z) for x, _, z in base]
    b = [(x, 0.56, z) for x, _, z in base]
    near, far = [], []
    for y, ring in [(-0.50, near), (0.50, far)]:
        ring.extend(
            [
                (-1.42, y, -0.69),
                (1.42, y, -0.69),
                (1.49, y, -0.62),
                (1.49, y, 0.62),
                (1.42, y, 0.69),
                (-1.42, y, 0.69),
                (-1.49, y, 0.62),
                (-1.49, y, -0.62),
            ]
        )
    m.bridge(far, near, clay)
    for flat, ring, front in [(a, near, True), (b, far, False)]:
        for i in range(4):
            j = (i + 1) % 4
            strip = [flat[i], ring[2 * i], ring[2 * i + 1], flat[j]]
            corner = [flat[i], ring[2 * i - 1], ring[2 * i]]
            for face in [strip, corner]:
                m.face(face if front else face[::-1], edge)


def carton(m):
    blue, white = "0095FB", "FFF3EE"
    m.loft([rect(z, 1.36, 1.23) for z in (-1.15, -0.86, 0.22, 0.46)], [blue, white, blue], blue, blue)
    for side in (-1, 1):
        with m.frame((0, 0, 0), 0 if side < 0 else 180):
            m.face(
                [(-0.68, -0.615, 0.46), (0.68, -0.615, 0.46), (0.596, -0.045, 0.88), (-0.596, -0.045, 0.88)],
                "14AEFF",
            )
            m.face([(0.68, -0.615, 0.46), (0.68, 0.615, 0.46), (0.51, 0, 0.77)], "0060BF")
            m.face([(0.68, -0.615, 0.46), (0.51, 0, 0.77), (0.596, -0.045, 0.88)], "0077D1")
            m.face([(0.51, 0, 0.77), (0.68, 0.615, 0.46), (0.596, 0.045, 0.88)], "0077D1")
            m.face([(0.596, -0.045, 0.88), (0.51, 0, 0.77), (0.596, 0.045, 0.88)], "0059B9")
            drop = [
                "....#....",
                "...###...",
                "..#####..",
                ".#######.",
                ".#######.",
                "##.######",
                "##.######",
                "##..#####",
                ".#######.",
                "..#####..",
                "...###...",
            ]
            for j, row in enumerate(drop):
                for i, c in enumerate(row):
                    if c == "#":
                        x, z = (i - 4.5) * 0.072, 0.11 - j * 0.08
                        m.face(
                            [
                                (x, -0.619, z - 0.08),
                                (x + 0.072, -0.619, z - 0.08),
                                (x + 0.072, -0.619, z),
                                (x, -0.619, z),
                            ],
                            blue,
                        )
    m.box((0, 0, 0.99), (1.20, 0.103, 0.244), white, 0.014)


def phone(m):
    silver, black = "BDBECE", "11101B"

    def outline(z, w, h, r):
        return [
            (x * (w / 2 - r) + r * cos(t), y * (h / 2 - r) + r * sin(t), z)
            for i, (x, y) in enumerate([(1, -1), (1, 1), (-1, 1), (-1, -1)])
            for t in [pi / 2 * (i - 1 + k / 4) for k in range(5)]
        ]

    m.loft(
        [
            outline(z, w, h, r)
            for z, w, h, r in [
                (-0.125, 1.29, 2.56, 0.125),
                (-0.099, 1.345, 2.62, 0.147),
                (0.065, 1.345, 2.62, 0.147),
                (0.096, 1.301, 2.57, 0.125),
                (0.096, 1.245, 2.52, 0.114),
                (0.11, 1.219, 2.49, 0.109),
            ]
        ],
        ["797886", "9A98AA", "F9F7FF", silver, "363444"],
        "41405B",
        black,
    )
    # 색 띠에 석양과 구름의 가로 픽셀을 직접 배치한다.
    colors = [
        "1C095A",
        "33157D",
        "4B188F",
        "62189C",
        "861DA4",
        "810BA3",
        "AF138F",
        "F42B79",
        "D92C95",
        "900998",
        "7E1A9E",
        "45087D",
        "330A73",
        "2B146E",
        "231462",
    ]

    def stripe(x1, x2, y1, y2, z, code):
        m.face([(x1, y1, z), (x2, y1, z), (x2, y2, z), (x1, y2, z)], code)

    for j, color in enumerate(colors):
        i = 1.16 - j * 0.155
        w = 0.53 if j in (0, 14) else 0.559
        stripe(-w, w, i - 0.155, i, 0.113, color)
    for j, (width, color) in enumerate(
        [
            (0.092, "FFBD5A"),
            (0.159, "FFC260"),
            (0.213, "FFAC59"),
            (0.255, "FFA550"),
            (0.279, "FF9556"),
            (0.289, "FF825D"),
        ]
    ):
        stripe(-width, width, 0.036 - j * 0.043, 0.079 - j * 0.043, 0.117, color)
    for j, (x, w) in enumerate(
        [
            (0.06, 0.25),
            (-0.05, 0.14),
            (0.02, 0.23),
            (-0.03, 0.18),
            (0.03, 0.118),
            (-0.04, 0.11),
            (0.034, 0.062),
        ]
    ):
        y = -0.296 - j * 0.093
        stripe(x - w, x + w, y - 0.039, y, 0.12, "FF8795" if j < 4 else "DF3CAF")
    for x, y, w, h, code in [
        (-0.16, -0.233, 0.79, 0.058, "FF5263"),
        (0.305, 0.50, 0.48, 0.074, "D933B6"),
        (0.33, 0.575, 0.31, 0.093, "AD2ACB"),
        (0.37, 0.67, 0.15, 0.079, "9B23C4"),
        (-0.32, 0.21, 0.48, 0.077, "EF36AE"),
        (-0.374, 0.29, 0.295, 0.08, "D92ABB"),
        (-0.4, 0.37, 0.135, 0.076, "C221BA"),
        (-0.4, -0.55, 0.267, 0.048, "CB339A"),
    ]:
        stripe(x - w / 2, x + w / 2, y, y + h, 0.119, code)
    m.face(
        [(-0.557, 0.513, 0.123), (-0.02, 1.158, 0.123), (-0.535, 1.158, 0.123), (-0.557, 1.09, 0.123)],
        "60428F",
    )
    m.box((0, 1.15, 0.12), (0.47, 0.16, 0.009), black)
    with m.frame((0.02, 1.125, 0.125)):
        m.lathe([(0, 0.032), (0.006, 0.032)], 10, "474568", None, "5B5D89")
    m.box((0.677, 0.42, 0), (0.035, 0.35, 0.064), silver, 0.009)
    m.box((0, -1.314, 0), (0.29, 0.012, 0.063), black)
    m.box((-0.394, 0.93, -0.123), (0.407, 0.511, 0.067), "77768C", 0.032)
    for y in (0.833, 1.029):
        with m.frame((-0.425, y, -0.162)):
            m.lathe([(-0.02, 0.09), (0.015, 0.09)], 12, black, "171932", None)


def banana(m):
    cocoa = "833418"
    rings = []
    # 호를 따라 각 단면을 돌려 껍질의 능선을 한쪽 끝에서 반대편까지 잇는다.
    for x, z, angle, r in [
        (-1.33, -0.80, -8, 0.158),
        (-1.13, -0.813, -6, 0.174),
        (-0.96, -0.833, -3, 0.28),
        (-0.64, -0.84, 4, 0.351),
        (-0.26, -0.786, 14, 0.394),
        (0.102, -0.65, 27, 0.396),
        (0.40, -0.435, 43, 0.397),
        (0.612, -0.156, 62, 0.359),
        (0.70, 0.126, 80, 0.307),
        (0.71, 0.31, 97, 0.233),
        (0.693, 0.41, 100, 0.158),
        (0.646, 0.675, 101, 0.14),
        (0.64, 0.696, 100, 0.171),
        (0.602, 0.875, 102, 0.182),
    ]:
        a = radians(angle)
        rings.append([(x - v * sin(a), u, z + v * cos(a)) for u, v, _ in circle(0, r, 8)])
    m.loft(rings, [cocoa] + ["FFC202"] * 8 + ["FFDC02", "F9B600", cocoa, cocoa], "652710", "AC5327")


def duck(m):
    yellow, amber = "FFC500", "F6A700"
    rings = []
    for z, w, length, cy in [
        (-0.69, 0.397, 0.657, -0.045),
        (-0.63, 0.567, 0.859, -0.05),
        (-0.46, 0.693, 1.047, -0.01),
        (-0.188, 0.737, 1.145, 0),
        (0.053, 0.703, 1.119, 0.037),
        (0.222, 0.593, 0.99, 0.098),
        (0.297, 0.419, 0.86, 0.12),
    ]:
        ring = []
        for x, y, _ in circle(0, 1, 18):
            tail = max(0, y) ** 8 * max(0, z + 0.35)
            ring.append((x * w, y * length + cy + tail * 0.118, z + tail * 0.415))
        rings.append(ring)
    m.loft(rings, [amber, yellow, yellow, yellow, yellow, yellow], amber)
    for i, point in enumerate(rings[-1]):
        m.face([rings[-1][i - 1], point, (0, 0, 0.315)], yellow)
    m.ellipsoid((0, -0.438, 0.656), (0.609, 0.60, 0.604), yellow, 16, 9)
    for side in (-1, 1):
        # 날개의 끝과 꼬리 부분을 위로 올린다.
        with m.frame((side * 0.676, 0.04, -0.025), 12, "X"):
            m.ellipsoid((0, 0, 0), (0.226, 0.706, 0.28), "FFBD00", 12, 7)
        with m.frame((0, -0.43, 0.74), side * 24):
            m.box((0, -0.58, 0), (0.14, 0.066, 0.164), "151016", 0.008)
            m.box((-0.027, -0.614, 0.045), (0.052, 0.012, 0.052), "FFFFF4")
    for z, width, depth, h, col in [
        (0.482, 0.518, 0.412, 0.13, "D64504"),
        (0.589, 0.621, 0.474, 0.15, "FC6404"),
    ]:
        m.loft(
            [
                [(x, y - 1.045, v) for x, y, v in rect(z + dz, w, depth, b)]
                for dz, w, b in [
                    (-h / 2, width, 0.086),
                    (h * 0.28, width, 0.086),
                    (h * 0.5, width - 0.12, 0.064),
                ]
            ],
            [col, "FF7B08"],
            "B13500",
            col,
        )


def car(m):
    teal, dark, glass, white = "00BCBE", "26232B", "1C2333", "FFF6E8"
    m.transform @= Matrix.Diagonal((1.15, 1, 1.12, 1))
    # 차체 윗면의 두 경계가 범퍼부터 트렁크까지 흰 줄을 만든다.
    rows = []
    for y, w, z in [
        (-1.35, 0.525, 0.073),
        (-1.288, 0.565, 0.18),
        (-1.057, 0.57, 0.275),
        (-0.72, 0.57, 0.324),
        (-0.31, 0.54, 0.326),
        (0.23, 0.501, 0.32),
        (0.63, 0.545, 0.38),
        (0.788, 0.549, 0.481),
        (1.174, 0.536, 0.476),
        (1.302, 0.52, 0.30),
    ]:
        rows.append(
            [
                (-w + 0.056, y, -0.179),
                (w - 0.056, y, -0.179),
                (w, y, -0.11),
                (w, y, z - 0.069),
                (w - 0.09, y, z),
                (0.14, y, z),
                (-0.14, y, z),
                (-w + 0.09, y, z),
                (-w, y, z - 0.069),
                (-w, y, -0.11),
            ]
        )
    m.face(rows[0], teal)
    m.face(rows[-1][::-1], teal)
    for a, b in itertools.pairwise(rows):
        m.bridge(b, a, lambda i: white if i == 5 else teal)
    m.box((0, -1.36, -0.035), (0.707, 0.088, 0.296), white, 0.047)
    m.box((0, -1.411, -0.035), (0.563, 0.028, 0.168), "171522", 0.02)
    for x in (-0.16, -0.057, 0.057, 0.16):
        m.box((x, -1.425, -0.032), (0.037, 0.009, 0.09), "46404A")
    for x in (-0.403, 0.403):
        with m.frame((x, -1.267, 0.182), 28, "X"):
            m.box((0, 0, 0), (0.239, 0.23, 0.082), "007B8C", 0.026)
            m.box((0, -0.009, 0.044), (0.21, 0.21, 0.086), "FFF1BC", 0.024)
    # 전면 유리, 양쪽 기둥과 운전석
    with m.frame((0, 0.009, 0.448), -22, "X"):
        m.box((0, 0, 0), (0.76, 0.051, 0.372), glass, 0.012)
        for x in (-0.39, 0.39):
            m.box((x, 0, 0), (0.037, 0.063, 0.392), "72788C", 0.009)
        m.box((0, 0, 0.179), (0.782, 0.066, 0.032), "818399", 0.006)
        m.face(
            [
                (-0.36, -0.027, -0.148),
                (-0.271, -0.027, -0.148),
                (-0.027, -0.027, 0.158),
                (-0.125, -0.027, 0.158),
            ],
            "55637B",
        )
    m.box((0, 0.433, 0.331), (0.746, 0.613, 0.046), "151623", 0.02)
    with m.frame((0, 0.619, 0.533), -13, "X"):
        for i in range(4):
            m.box(((i - 1.5) * 0.136, 0, 0), (0.132, 0.174, 0.44), dark, 0.029)
    for x in (-0.317, 0.317):
        m.box((x, 1.067, 0.584), (0.099, 0.123, 0.294), "008F97", 0.014)
        m.box((x, 1.3, 0.109), (0.273, 0.054, 0.106), "F53231", 0.018)
    m.box((0, 1.096, 0.755), (1.049, 0.267, 0.161), teal, 0.017)
    for side, y in itertools.product((-1, 1), (-0.803, 0.807)):
        with m.frame((side * 0.686, y, -0.155), side * 90, "Y"):
            m.lathe(
                [
                    (-0.137, 0.351),
                    (-0.107, 0.415),
                    (0.107, 0.415),
                    (0.143, 0.352),
                    (0.143, 0.216),
                    (0.117, 0.187),
                    (0.117, 0.142),
                    (0.146, 0.142),
                ],
                20,
                [dark, dark, dark, "1D1C26", "433D4B", "B4AEB7", "D7CBD1"],
                dark,
                "8E8798",
            )


RACERS = {
    "watermelon": (watermelon, 0.75, -4, 14, 0.847, 0.235),
    "cola-can": (cola, 0.54, -3, 16, 0.842, 0.31),
    "egg": (egg, 0.40, 0, 9, 0.78, 0.295),
    "tennis-ball": (tennis, 0.44, 0, 1, 0.766, 0.35),
    "blue-duct-tape": (tape, 0.50, 49, 16, 0.82, 0.23),
    "instant-noodle-cup": (noodles, 0.60, -2, 14, 0.835, 0.37),
    "brick": (brick, 0.68, -33, 20, 0.876, 0.54),
    "milk-carton": (carton, 0.65, 30, 13, 0.84, 0.41),
    "smartphone": (phone, 0.58, 12, 50, 0.86, 0.26),
    "banana": (banana, 0.67, -26, 12, 0.823, 0.29),
    "rubber-duck": (duck, 0.56, 38, 12, 0.806, 0.435),
    "toy-car": (car, 0.62, 31, 17, 0.91, 0.414),
}


def main():
    PUBLIC.mkdir(parents=True, exist_ok=True)
    colliders = []
    for name, (build, length, yaw, elevation, coverage, roughness) in RACERS.items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        model = Model()
        build(model)
        mesh = make_mesh(name, model, length)
        points = hull([v.co for v in mesh.vertices])
        # 기존 충돌체와 같은 일차원 배열에 좌표 세 개씩 한 줄로 기록한다.
        rows = ",\n".join("      " + ", ".join(map(str, xyz)) for xyz in points)
        colliders.append(f'  {json.dumps(name)}: {{\n    "version": 1,\n    "points": [\n{rows}\n    ]\n  }}')
        render(mesh, yaw, elevation, coverage, roughness)
    HULLS.write_text("{\n" + ",\n".join(colliders) + "\n}\n", encoding="utf8")


if __name__ == "__main__":
    main()
