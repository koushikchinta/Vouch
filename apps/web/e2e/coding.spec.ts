import { expect, test } from "@playwright/test";

const sessionId = "1ac23a46-f15b-4943-9aad-98885497c716";
const taskId = "2ac23a46-f15b-4943-9aad-98885497c716";

function fixture() {
  return {
    id: sessionId,
    status: "active",
    created_at: new Date().toISOString(),
    agent: {
      name: "Coding interviewer",
      role: "Python Engineer",
      level: "Mid-level",
      duration_minutes: 30,
      record_audio: true,
      allow_hints: true,
      activities: ["Technical", "Coding", "Behavioral"],
    },
    tasks: [
      {
        id: taskId,
        title: "Remove duplicates",
        prompt:
          "Return unique integers in their original order. Example: [2, 2, 1] becomes [2, 1].",
        language: "python",
        code: "def unique(values):\n    pass\n",
        status: "active",
        revision: 0,
        submissions: [] as {
          code: string;
          language: string;
          revision: number;
        }[],
      },
    ],
    messages: [
      {
        id: "opening",
        role: "assistant",
        text: "I've opened a coding task in your notepad.",
        timestamp: new Date().toISOString(),
        notes: "",
        assistance: false,
      },
    ],
    evaluation: null,
  };
}

test("coding notepad flushes the current draft before hinting and preserves submitted code", async ({
  page,
}) => {
  const state = fixture();
  const code = "def unique(values):\n    seen = set()\n    result = []\n";
  let hintSawDraft = false;
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const context = new AudioContext();
        await context.resume();
        return context.createMediaStreamDestination().stream;
      },
    });
    HTMLMediaElement.prototype.play = async function () {
      setTimeout(() => this.dispatchEvent(new Event("ended")), 50);
    };
  });
  await page.route("**/api/interviews/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/readiness"))
      return route.fulfill({
        json: {
          ready: true,
          llm: { model: "lfm3:latest", ready: true },
          stt: { ready: true },
          tts: { ready: true },
        },
      });
    if (url.pathname.endsWith("/draft")) {
      const body = route.request().postDataJSON();
      expect(body.revision).toBe(state.tasks[0].revision);
      Object.assign(state.tasks[0], {
        code: body.code,
        language: body.language,
        revision: body.revision + 1,
      });
      return route.fulfill({ json: state.tasks[0] });
    }
    if (url.pathname.endsWith("/actions")) {
      const body = route.request().postDataJSON();
      expect(body.revision).toBe(state.tasks[0].revision);
      if (body.kind === "hint") {
        hintSawDraft = state.tasks[0].code === code;
        state.messages.push({
          id: "hint",
          role: "assistant",
          text: "Track the values you have seen.",
          notes: "Use a hash set to check membership before adding an item.",
          assistance: true,
          timestamp: new Date().toISOString(),
        });
      } else {
        state.tasks[0].status = "submitted";
        state.tasks[0].submissions = [
          {
            code: state.tasks[0].code,
            language: "python",
            revision: state.tasks[0].revision,
          },
        ];
        state.messages.push({
          id: "review",
          role: "assistant",
          text: "Can you explain the complexity?",
          notes: "",
          assistance: false,
          timestamp: new Date().toISOString(),
        });
      }
      return route.fulfill({ json: state });
    }
    if (url.pathname.includes("/speech/"))
      return route.fulfill({
        contentType: "audio/wav",
        body: Buffer.from("test-audio-playback-is-mocked"),
      });
    if (url.pathname === `/api/interviews/${sessionId}`)
      return route.fulfill({ json: state });
    return route.fulfill({ json: [] });
  });
  await page.goto(`/interview?session=${sessionId}`);
  const notepad = page.getByRole("textbox", {
    name: "Coding notepad",
    exact: true,
  });
  await expect(notepad).toBeVisible();
  await notepad.fill(code);
  // Clicking immediately exercises saving before the autosave timer fires.
  await page.getByRole("button", { name: "Give me a hint" }).click();
  await expect(
    page.getByText(
      "Use a hash set to check membership before adding an item.",
      { exact: true },
    ),
  ).toBeVisible();
  expect(hintSawDraft).toBe(true);
  await page.screenshot({
    path: "test-results/coding-desktop.png",
    fullPage: true,
  });
  await expect(page.getByRole("button", { name: "Submit code" })).toBeEnabled();
  await page.getByRole("button", { name: "Submit code" }).click();
  await expect(notepad).toHaveAttribute("readonly", "");
  await page.reload();
  await expect(notepad).toHaveValue(code);
  await expect(notepad).toHaveAttribute("readonly", "");
});

test("failed autosave retains candidate code and the mobile editor stays within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = fixture();
  await page.route("**/api/interviews/**", (route) => {
    if (route.request().url().endsWith("/draft"))
      return route.fulfill({
        status: 503,
        json: { detail: "Temporary save failure" },
      });
    if (
      new URL(route.request().url()).pathname === `/api/interviews/${sessionId}`
    )
      return route.fulfill({ json: state });
    if (route.request().url().endsWith("/readiness"))
      return route.fulfill({
        json: {
          ready: false,
          llm: { ready: false },
          stt: { ready: false },
          tts: { ready: false },
        },
      });
    return route.fulfill({ json: [] });
  });
  await page.goto(`/interview?session=${sessionId}`);
  const notepad = page.getByRole("textbox", {
    name: "Coding notepad",
    exact: true,
  });
  await notepad.fill("my_unsaved_code = True");
  await expect(
    page.getByRole("alert").filter({ hasText: "Temporary save failure" }),
  ).toBeVisible();
  await expect(notepad).toHaveValue("my_unsaved_code = True");
  await page.screenshot({
    path: "test-results/coding-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("candidate can open the notepad from an existing spoken interview", async ({
  page,
}) => {
  const state = fixture();
  const task = state.tasks[0];
  state.tasks = [];
  state.messages[0].text = "Reverse a linked list in place.";
  let opened = 0;
  await page.route("**/api/interviews/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/coding/open")) {
      opened++;
      state.tasks = [task];
      return route.fulfill({ json: state });
    }
    if (path.endsWith("/readiness"))
      return route.fulfill({
        json: {
          ready: false,
          llm: { ready: false },
          stt: { ready: false },
          tts: { ready: false },
        },
      });
    return route.fulfill({ json: path.endsWith(sessionId) ? state : [] });
  });
  await page.goto(`/interview?session=${sessionId}`);
  await expect(
    page.getByRole("textbox", { name: "Coding notepad", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Open coding notepad" }).click();
  const editor = page.getByRole("textbox", {
    name: "Coding notepad",
    exact: true,
  });
  await expect(editor).toBeInViewport();
  await page.getByRole("button", { name: "Show coding notepad" }).click();
  await expect(editor).toBeInViewport();
  expect(opened).toBe(1);
});
