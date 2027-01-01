import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
  previewAnchor,
  previewPosition,
  previewRotation,
  unityPosition,
  unityRotation,
} from "@/views/space/spaceCoordinates";

describe("Space viewport and Unity coordinates", () => {
  it("places the scene relative to a rotated map point and inverts a surface pick", () => {
    const anchor = previewPosition([2, 1, 3]);
    const rotation = previewAnchor([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    const surface = previewPosition([0, 0.5, 1])
      .applyQuaternion(rotation)
      .add(anchor);
    expect(unityPosition(surface)).toEqual([3, 1.5, 3]);
    expect(
      unityPosition(surface.sub(anchor).applyQuaternion(rotation.invert()))
    ).toEqual([0, 0.5, 1]);
  });
  it("uses Unity's Z then X then Y convention for compound rotations", () => {
    const v = new Vector3(0.28, 0.31, 0.6);
    const expected = v
      .clone()
      .applyAxisAngle(new Vector3(0, 0, 1), Math.PI / 4)
      .applyAxisAngle(new Vector3(1, 0, 0), Math.PI / 6)
      .applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 3);
    const actual = previewPosition(v.toArray()).applyQuaternion(
      previewRotation([30, 60, 45])
    );
    expect(actual.distanceTo(previewPosition(expected.toArray()))).toBeLessThan(
      0.00001
    );
  });
  it("preserves the quaternion even at a 90 degree pitch", () => {
    const input = new Quaternion().setFromAxisAngle(
      new Vector3(1, 0, 0),
      Math.PI / 2
    );
    expect(previewRotation(unityRotation(input)).angleTo(input)).toBeLessThan(
      0.00001
    );
  });
});
