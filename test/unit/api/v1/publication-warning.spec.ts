import { beforeEach, describe, expect, it, vi } from "vitest";
import { takePhoto } from "@/api/v1/verse";
import { createWriteOptions } from "@/api/v1/write-contract";

const mocks = vi.hoisted(() => ({ request: vi.fn(), confirm: vi.fn() }));
vi.mock("@/utils/request", () => ({ default: mocks.request }));
vi.mock("@/utils/confirmResourceInfo", () => ({
  confirmResourceInfo: mocks.confirm,
}));

const revision = `sha256:${"a".repeat(64)}`;
const key = `sha256:${"b".repeat(64)}`;
const warnings = [
  {
    entityId: 904,
    resourceId: 803,
    type: "audio",
    name: "click02.mp3",
    reason: "duration",
  },
];
const challenge = (confirmationKey = key) => ({
  response: {
    status: 422,
    data: {
      code: "resource_info_confirmation_required",
      warnings,
      confirmationKey,
    },
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.confirm.mockResolvedValue(true);
});

describe("resource information confirmation", () => {
  it("reuses the original operation and revision and verifies only the successful receipt", async () => {
    const write = { ...createWriteOptions(revision), onAcknowledged: vi.fn() };
    const receipt = {
      operationId: write.operationId,
      targetId: 497,
      targetType: "verse",
      action: "publish",
      status: "completed",
      serverRevision: revision,
    };
    mocks.request
      .mockRejectedValueOnce(challenge())
      .mockResolvedValueOnce({ data: { writeReceipt: receipt } });
    await takePhoto(497, write);
    expect(mocks.confirm).toHaveBeenCalledWith(warnings);
    expect(mocks.request).toHaveBeenCalledTimes(2);
    const [first, second] = mocks.request.mock.calls.map(([config]) => config);
    expect(first.data).toEqual({});
    expect(second).toEqual({ ...first, data: { confirmResourceInfo: key } });
    expect(second.headers["Idempotency-Key"]).toBe(write.operationId);
    expect(second.headers["If-Match"]).toBe('"' + revision + '"');
    expect(write.onAcknowledged).toHaveBeenCalledOnce();
  });

  it("does not publish if the user cancels or the session changed", async () => {
    mocks.request.mockRejectedValue(challenge());
    mocks.confirm.mockResolvedValueOnce(false);
    await expect(takePhoto(497)).rejects.toBe("cancel");
    expect(mocks.request).toHaveBeenCalledOnce();
    const current = vi
      .fn()
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false);
    await expect(takePhoto(497, undefined, current)).rejects.toBe("cancel");
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });

  it("requires a new choice for changed metadata and stops for a repeated challenge", async () => {
    const updated = challenge(revision);
    mocks.request.mockRejectedValueOnce(challenge()).mockRejectedValue(updated);
    await expect(takePhoto(497)).rejects.toBe(updated);
    expect(mocks.confirm).toHaveBeenCalledTimes(2);
    expect(mocks.request).toHaveBeenCalledTimes(3);
    expect(mocks.request.mock.calls[2][0].data).toEqual({
      confirmResourceInfo: revision,
    });
  });

  it.each([
    new Error("timeout"),
    { response: { status: 409, data: challenge().response.data } },
    { response: { status: 422, data: { code: "missing_file" } } },
    challenge(""),
    {
      response: {
        status: 422,
        data: { ...challenge().response.data, warnings: [] },
      },
    },
  ])("does not confirm or replay other errors", async (error) => {
    mocks.request.mockRejectedValue(error);
    await expect(takePhoto(497)).rejects.toBe(error);
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
