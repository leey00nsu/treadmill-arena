r"""Generate the checked-in base racer assets with Blender and macOS sips.

Generated with Blender 5.4.0 Alpha (745ab9a3e3c5). To regenerate:
  blender -b -t 1 --factory-startup --python-exit-code 1 \
    --python scripts/prepare-base-racers.py -- /path/to/originals
"""

import argparse
import itertools
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector


SOURCE_STEMS = (
    "01-cola-can",
    "02-blue-duct-tape",
    "04-instant-noodle-cup",
    "06-watermelon",
    "09-tennis-ball",
    "10-egg",
    "11-brick",
    "12-milk-carton",
    "13-smartphone",
    "15-banana",
    "16-rubber-duck",
    "17-toy-car",
)
MAX_TRIANGLES = 9000
MAX_DIMENSION_METRES = 0.75
THUMBNAIL_PIXELS = 384


def mesh_bounds(mesh):
    minimum = Vector(min(vertex.co[axis] for vertex in mesh.vertices) for axis in range(3))
    maximum = Vector(max(vertex.co[axis] for vertex in mesh.vertices) for axis in range(3))
    return minimum, maximum


def convex_hull_points(mesh):
    vertices = [vertex.co.copy() for vertex in mesh.vertices]
    # Sample support points, including both ends of each principal axis.
    directions = [
        Vector(direction)
        for direction in itertools.product(range(-2, 3), repeat=3)
        if max(map(abs, direction)) == 2
    ]
    support_points = sorted({
        tuple(max(vertices, key=direction.dot))
        for direction in directions
    })

    hull = bmesh.new()
    try:
        for point in support_points:
            hull.verts.new(point)
        result = bmesh.ops.convex_hull(hull, input=list(hull.verts))
        if hull.calc_volume() <= 0:
            raise ValueError("Expected a convex hull with nonzero volume")
        exterior_vertices = {
            vertex
            for element in result["geom"]
            if isinstance(element, bmesh.types.BMFace)
            for vertex in element.verts
        }
        # Blender Z-up to glTF Y-up is a rotation around X, (x, z, -y).
        return sorted(
            tuple(round(coordinate, 6) or 0.0 for coordinate in (vertex.co.x, vertex.co.z, -vertex.co.y))
            for vertex in exterior_vertices
        )
    finally:
        hull.free()


def prepare_model(source, destination):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if len(meshes) != 1:
        raise ValueError(f"{source.name}: expected one mesh")
    obj = meshes[0]
    obj.name = destination.stem
    mesh = obj.data
    mesh.name = destination.stem
    if mesh.color_attributes.active_color is None:
        raise ValueError(f"{source.name}: expected active vertex colors")

    mesh.transform(obj.matrix_world.copy())
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)

    mesh.calc_loop_triangles()
    if len(mesh.loop_triangles) > MAX_TRIANGLES:
        modifier = obj.modifiers.new(name="Simplify", type="DECIMATE")
        modifier.ratio = MAX_TRIANGLES / len(mesh.loop_triangles)
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        mesh = obj.data

    # Remove any invalid topology before measuring bounds and sampling the hull.
    mesh.validate()
    # Smooth the decimated surface while splitting normals at hard edges.
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.set_sharp_from_angle(angle=math.radians(50))

    minimum, maximum = mesh_bounds(mesh)
    scale = MAX_DIMENSION_METRES / max(maximum - minimum)
    center = (minimum + maximum) / 2
    mesh.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(-center))
    hull = convex_hull_points(mesh)

    bpy.ops.export_scene.gltf(
        filepath=str(destination),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_texcoords=False,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_animations=False,
    )
    return hull


def write_colliders(destination, colliders):
    # The JSON uses a flat array for direct conversion to Rapier's Float32Array.
    # Keep each XYZ triple on its own line for review.
    records = []
    for slug, points in colliders.items():
        rows = ",\n".join(f"      {', '.join(map(str, point))}" for point in points)
        records.append(f'  {json.dumps(slug)}: {{\n    "version": 1,\n    "points": [\n{rows}\n    ]\n  }}')
    destination.write_text("{\n" + ",\n".join(records) + "\n}\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", type=Path, help="directory containing the original numbered GLB and PNG pairs")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    source = args.source.resolve()

    root = Path(__file__).resolve().parents[1]
    public = root / "public" / "racers" / "base"
    collider_file = root / "src" / "entities" / "racer" / "base-colliders.json"
    missing = [
        f"{stem}.{extension}"
        for stem in SOURCE_STEMS
        for extension in ("glb", "png")
        if not (source / f"{stem}.{extension}").is_file()
    ]
    if missing:
        parser.error(f"missing approved originals in {source}: {', '.join(missing)}")
    if not shutil.which("sips"):
        parser.error("sips is required to resize the original thumbnails")

    pairs = [(stem, stem.split("-", 1)[1]) for stem in SOURCE_STEMS]
    asset_names = [f"{slug}.{extension}" for _, slug in pairs for extension in ("glb", "png")]
    destinations = [*(public / name for name in asset_names), collider_file]
    if any(path.resolve().is_relative_to(source) for path in destinations):
        parser.error("deployment files must be outside the original asset directory")

    # Finish generation before publishing any files into the checkout.
    with tempfile.TemporaryDirectory(prefix="prepare-base-racers-") as temporary:
        staging = Path(temporary)
        colliders = {}
        for stem, slug in pairs:
            original_model = source / f"{stem}.glb"
            original_thumbnail = source / f"{stem}.png"
            model = staging / f"{slug}.glb"
            thumbnail = staging / f"{slug}.png"
            colliders[slug] = prepare_model(original_model, model)
            subprocess.run(
                ["sips", "-Z", str(THUMBNAIL_PIXELS), str(original_thumbnail), "--out", str(thumbnail)],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            for original, deployed in ((original_model, model), (original_thumbnail, thumbnail)):
                if deployed.stat().st_size >= original.stat().st_size:
                    raise ValueError(f"{deployed.name}: expected a smaller deployment file")
            print(f"{slug}: {model.stat().st_size} GLB bytes, {thumbnail.stat().st_size} PNG bytes, "
                  f"{len(colliders[slug])} hull vertices", flush=True)

        write_colliders(staging / collider_file.name, colliders)
        for destination in destinations:
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(staging / destination.name, destination)


if __name__ == "__main__":
    main()
