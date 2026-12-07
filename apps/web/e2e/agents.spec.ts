import { expect, test } from "@playwright/test";

test("create, persist, publish, and duplicate an interviewer", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Loading your agents…")).not.toBeVisible();
  await page.screenshot({
    path: "test-results/studio-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Create agent", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: "Interview language" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("combobox", { name: "Interview language" }),
  ).toHaveValue("en");
  await dialog
    .getByRole("textbox", { name: "Agent name" })
    .fill("Platform interviewer");
  await dialog
    .getByRole("textbox", { name: "Target role" })
    .fill("Platform Engineer");
  await dialog.getByRole("tab", { name: /Requirements/ }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "Save audio recording" }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Save agent" }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  const card = page.getByRole("article").filter({
    has: page.getByRole("heading", {
      name: "Platform interviewer",
      exact: true,
    }),
  });
  await expect(card).toBeVisible();
  await card.getByLabel("Actions for Platform interviewer").click();
  await card.getByRole("button", { name: "Publish configuration" }).click();
  await expect(card.getByText("published", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "View configuration" }).click();
  await expect(
    page.getByRole("dialog").getByRole("textbox", { name: "Agent name" }),
  ).toBeDisabled();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  // The action menu stays open until dismissed or its card is removed.
  await card.getByRole("button", { name: "Duplicate as draft" }).click();
  await expect(
    page.getByRole("dialog").getByRole("textbox", { name: "Agent name" }),
  ).toHaveValue("Platform interviewer (copy)");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
});

test("template configuration validates weights and fits a mobile screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await page
    .getByRole("button", { name: /ENGINEERING Frontend engineer/ })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: /Evaluation/ }).click();
  await dialog.getByRole("spinbutton", { name: "Weight %" }).first().fill("1");
  await dialog.getByRole("button", { name: "Save agent" }).click();
  await expect(dialog.getByRole("alert")).toContainText("totaling 100%");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.screenshot({
    path: "test-results/studio-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("speech setup distinguishes configuration from a working provider", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Project setup", exact: true })
    .click();
  await expect(page.getByText(/Speech service not configured/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Transcribe English clip" }),
  ).toBeDisabled();
});

test("speech check sends an English WAV and shows the provider transcript", async ({
  page,
}) => {
  await page.route("**/api/speech/status", (route) =>
    route.fulfill({
      json: {
        provider: "cohere-transcribe",
        model: "CohereLabs/cohere-transcribe-2.0-nano",
        language: "en",
        configured: true,
        native_streaming: false,
      },
    }),
  );
  await page.route("**/api/speech/transcriptions?language=en", (route) => {
    expect(route.request().headers()["content-type"]).toBe("audio/wav");
    expect(route.request().postDataBuffer()?.toString()).toBe(
      "browser-upload-fixture",
    );
    return route.fulfill({
      json: {
        text: "I would use PostgreSQL.",
        language: "en",
        duration_seconds: 2,
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Project setup", exact: true })
    .click();
  await page.getByLabel("English audio clip").setInputFiles({
    name: "fixture.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from("browser-upload-fixture"),
  });
  await page.getByRole("button", { name: "Transcribe English clip" }).click();
  await expect(
    page.getByText("I would use PostgreSQL.", { exact: true }),
  ).toBeVisible();
});
