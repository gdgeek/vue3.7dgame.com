import { Box3, Matrix4, Mesh, Object3D, Vector3 } from "three";
import type { Action } from "./lua";
import type { Point, World } from "./scene";

// In Factories.buildTask these effects enable the Point's BoxCollider after
// its asset has loaded. Disabling the grab interactable leaves the box intact.
export function hasCollider(point: Point): boolean {
  return (
    !!point.action || point.movable !== undefined || point.triggers.length > 0
  );
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}
function info(point: Point, world: World) {
  const raw = world.resources.get(String(point.data.resource))?.info;
  if (typeof raw !== "string") return record(raw);
  try {
    return record(JSON.parse(raw));
  } catch {
    return {};
  }
}

// Legacy GLBs without resource bounds use their initial local mesh bounds.
// Point nodes, tooltips and visual helpers aren't part of their parent's asset.
function meshBounds(point: Point, world: World) {
  const bounds = new Box3();
  function visit(parent: Object3D, matrix: Matrix4) {
    for (const child of parent.children) {
      if (!child.visible || child === point.tooltip || world.targets.has(child))
        continue;
      if (child.matrixAutoUpdate) child.updateMatrix();
      const local = new Matrix4().multiplyMatrices(matrix, child.matrix);
      if (child instanceof Mesh) {
        const g = child.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (g.boundingBox)
          bounds.union(g.boundingBox.clone().applyMatrix4(local));
      }
      visit(child, local);
    }
  }
  visit(point.object, new Matrix4());
  return bounds.isEmpty() ? undefined : bounds;
}

export function localColliderBounds(
  point: Point,
  world: World
): Box3 | undefined {
  if (!hasCollider(point)) return;
  const center = new Vector3();
  const size = new Vector3(1, 1, 1);
  if (point.kind === "polygen" || point.kind === "voxel") {
    const resource = info(point, world);
    const s = record(resource.size);
    const c = record(resource.center);
    size.set(Number(s.x), Number(s.y), Number(s.z));
    if (![size.x, size.y, size.z].every((v) => Number.isFinite(v) && v > 0))
      return meshBounds(point, world);
    // Stored resource bounds already use the platform's Three coordinate system.
    center.set(Number(c.x) || 0, Number(c.y) || 0, Number(c.z) || 0);
    if (![center.x, center.y, center.z].every(Number.isFinite)) return;
  } else if (point.kind === "picture") {
    const pixels = record(info(point, world).size);
    const aspect = Number(pixels.y) / Number(pixels.x);
    const width = Number(point.data.width);
    size.x = Number.isFinite(width) && width > 0 ? width : 1;
    size.y = size.x * (Number.isFinite(aspect) && aspect > 0 ? aspect : 1);
    size.z = 0.125;
  } else if (point.kind === "native") {
    return meshBounds(point, world);
  }
  // Text and Video use their visible rectangles for mouse picking only.
  // Their runtime BoxCollider is added with the unit size by AskComponent.
  return new Box3().setFromCenterAndSize(center, size);
}

class Collider {
  readonly center = new Vector3();
  readonly edges = [new Vector3(), new Vector3(), new Vector3()];
  readonly bounds = new Box3();
  private local?: Box3;
  constructor(readonly point: Point) {}
  update(world: World) {
    this.bounds.makeEmpty();
    const { object } = this.point;
    for (let o: Object3D | null = object; o; o = o.parent)
      if (!o.visible) return;
    const box = (this.local ??= localColliderBounds(this.point, world));
    if (!box) return;
    object.updateWorldMatrix(true, false);
    const m = object.matrixWorld;
    if (!m.determinant()) return;
    this.bounds.copy(box).applyMatrix4(m);
    const [x, y, z] = this.edges;
    box.getSize(this.center).multiplyScalar(0.5);
    x.setFromMatrixColumn(m, 0).multiplyScalar(this.center.x);
    y.setFromMatrixColumn(m, 1).multiplyScalar(this.center.y);
    z.setFromMatrixColumn(m, 2).multiplyScalar(this.center.z);
    box.getCenter(this.center).applyMatrix4(m);
  }
  radius(axis: Vector3) {
    const [x, y, z] = this.edges;
    return (
      Math.abs(x.dot(axis)) + Math.abs(y.dot(axis)) + Math.abs(z.dot(axis))
    );
  }
}

// SAT: test both sets of face normals and the nine edge cross products.
// Transforming half-edges directly also handles mirrored and scaled parents.
const axis = new Vector3();
const delta = new Vector3();
function intersects(a: Collider, b: Collider) {
  if (!a.bounds.intersectsBox(b.bounds)) return false;
  delta.subVectors(a.center, b.center);
  function separates(x: Vector3, y: Vector3) {
    axis.crossVectors(x, y);
    return Math.abs(delta.dot(axis)) > a.radius(axis) + b.radius(axis);
  }
  for (let i = 0; i < 3; i++) {
    const next = (i + 1) % 3;
    if (
      separates(a.edges[i], a.edges[next]) ||
      separates(b.edges[i], b.edges[next])
    )
      return false;
    for (let j = 0; j < 3; j++)
      if (separates(a.edges[i], b.edges[j])) return false;
  }
  return true;
}

interface Pair {
  a: Collider;
  b: Collider;
  actions: Action[];
  inside: boolean;
}

function ownsBody(point: Point) {
  return point.movable !== undefined || point.triggers.length > 0;
}

// ActionEffect adds a box but no Rigidbody. It belongs to the nearest
// TriggerEffect or MovedEffect body. Only the former listens for enter.
function enclosingTrigger(point: Point, world: World) {
  if (!point.action || ownsBody(point)) return;
  for (let o = point.object.parent; o; o = o.parent) {
    const ancestor = world.targets.get(o);
    if (ancestor && ownsBody(ancestor))
      return ancestor.triggers.length ? ancestor : undefined;
  }
}

// TriggerEffect.AddTrigger creates the source box even for an empty target.
// OnTriggerEnter matches the other collider's nearest Point by exact UUID.
function triggerIndex(world: World) {
  const byUuid = new Map<string, Point[]>();
  const owners = new Map<Point, Point>();
  const parts = new Map<Point, Point[]>();
  for (const point of world.targets.values()) {
    const group = byUuid.get(point.uuid);
    if (group) group.push(point);
    else byUuid.set(point.uuid, [point]);

    const owner = enclosingTrigger(point, world);
    if (!owner) continue;
    owners.set(point, owner);
    const children = parts.get(owner);
    if (children) children.push(point);
    else parts.set(owner, [point]);
  }

  function match(source: Point, target: string) {
    const matches = target
      ? (byUuid.get(target)?.filter((other) => other !== source) ?? [])
      : [];
    const boxes = matches.filter(hasCollider);
    const colliders = boxes.filter((p) => owners.get(p) !== source);
    const status = !target
      ? "empty"
      : !matches.length
        ? "missing"
        : !boxes.length
          ? "no-collider"
          : !colliders.length
            ? "same-body"
            : "matched";
    return { status, colliders } as const;
  }
  return { match, parts };
}

export function createTriggerMatcher(world: World) {
  return triggerIndex(world).match;
}

// The player and the audit describe the same collisions. Never infer a
// different UUID from a similar name or add a box to a rotation-only node.
export function inspectTriggers(world: World) {
  const points = [...world.targets.values()];
  let colliderOnly = 0;
  const triggerIssues = new Set<string>();
  const match = createTriggerMatcher(world);
  const referenced = new Set(
    points.flatMap((p) =>
      p.triggers.flatMap((t) => match(p, t.target).colliders)
    )
  );
  function onlyCollider(point: Point, action: Action) {
    if (!action.uuid || !referenced.has(point)) return false;
    // Empty targets still supply a box to other triggers in Unity. Keep a
    // warning whenever a binding or dynamic dispatch might rely on the event.
    return !world.scripts.some(
      ({ source, events }) =>
        source.includes(action.uuid) ||
        JSON.stringify(events ?? {}).includes(action.uuid) ||
        /\b(?:rawset|load|loadstring)\s*\(|\b(?:meta|verse)\s*\[\s*[^'"\s]/.test(
          source
        )
    );
  }
  for (const p of points) {
    for (const { target, action } of p.triggers) {
      const { status } = match(p, target);
      if (status === "empty") {
        if (onlyCollider(p, action)) colliderOnly++;
        else triggerIssues.add("触发目标留空");
      } else if (status === "missing")
        triggerIssues.add(
          p.object.name.slice(0, 64) +
            " 的目标 UUID 没有对应节点（" +
            target.slice(0, 36) +
            "）"
        );
      else if (status === "same-body")
        triggerIssues.add(
          p.object.name.slice(0, 64) + " 与目标属于同一刚体，无法互相触发"
        );
      else if (status === "no-collider")
        triggerIssues.add(
          p.object.name.slice(0, 64) +
            " 的目标节点没有碰撞组件（" +
            (
              points.find((other) => other.uuid === target)?.object.name ||
              target
            ).slice(0, 64) +
            "）"
        );
    }
  }
  return { colliderOnly, issues: [...triggerIssues] };
}

// TriggerEffect iterates its dictionary in first registration order, even
// when a later AddTrigger adds a second target UUID to an existing entry.
function registrations(source: Point) {
  const groups = new Map<string, { action: Action; targets: Set<string> }>();
  for (const { action, target } of source.triggers) {
    let group = groups.get(action.uuid);
    if (!group) {
      group = { action, targets: new Set() };
      groups.set(action.uuid, group);
    }
    if (target) group.targets.add(target);
  }
  return groups.values();
}

export function collisionStep(world: World, post: (action: Action) => void) {
  const { match, parts } = triggerIndex(world);
  const colliders = new Map<Point, Collider>();
  const pairs: Pair[] = [];
  function collider(point: Point) {
    let c = colliders.get(point);
    if (!c) {
      c = new Collider(point);
      colliders.set(point, c);
    }
    return c;
  }
  for (const source of world.targets.values()) {
    if (!source.triggers.length) continue;
    const contacts = new Map<Point, Action[]>();
    for (const { action, targets } of registrations(source)) {
      for (const target of targets) {
        for (const other of match(source, target).colliders) {
          const actions = contacts.get(other);
          if (actions) actions.push(action);
          else contacts.set(other, [action]);
        }
      }
    }
    for (const [other, actions] of contacts) {
      const b = collider(other);
      pairs.push({ a: collider(source), b, actions, inside: false });
      // A compound body's action-only child is not itself a trigger. Its
      // contact notifies the parent only if the other box is a trigger
      // (MovedEffect.isTrigger is true in WebGL). Each box enters separately.
      if (ownsBody(other))
        for (const child of parts.get(source) ?? [])
          pairs.push({ a: collider(child), b, actions, inside: false });
    }
  }
  let elapsed = 0;
  return (dt?: number) => {
    if (!pairs.length) return;
    if (dt !== undefined) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      // TimeManager.asset. All substeps see the same sampled transforms, so
      // scan once and carry the remainder without repeating enter events.
      elapsed += Math.min(dt, 0.1);
      if (elapsed < 0.0167) return;
      elapsed %= 0.0167;
    }
    for (const c of colliders.values()) c.update(world);
    for (const pair of pairs) {
      const inside = intersects(pair.a, pair.b);
      if (inside && !pair.inside)
        for (const action of pair.actions) post(action);
      pair.inside = inside;
    }
  };
}
