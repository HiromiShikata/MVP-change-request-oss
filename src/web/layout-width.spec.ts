import { expect, type Page, test } from "@playwright/test";

const screens = [
  {
    name: "改修依頼の詳細",
    storyId: "changerequest-changerequestview--confirmed",
  },
  { name: "資料の詳細", storyId: "document-app--detail" },
] as const;

const viewports = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
] as const;

for (const screen of screens) {
  for (const viewport of viewports) {
    test(`${screen.name} has no horizontal overflow at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/iframe.html?id=${screen.storyId}&viewMode=story`);
      await page.waitForSelector("#storybook-root > *");
      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(widths.scrollWidth).toBe(widths.clientWidth);
    });
  }
}

test("SystemForm displays the full system name at smartphone width", async ({
  page,
}) => {
  const systemName = "example-app-long-system-name-for-layout-check";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    "/iframe.html?id=customer-systemform--long-system-name&viewMode=story",
  );
  await page.waitForSelector('input[name="name"]');
  const nameInput = page.locator('input[name="name"]');
  await expect(nameInput).toHaveValue(systemName);
  const dimensions = await nameInput.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight);
  const box = await nameInput.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  const pageWidths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(pageWidths.scrollWidth).toBe(pageWidths.clientWidth);
});

test("FileField aligns the button and status text at desktop width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/iframe.html?id=filefield--default&viewMode=story");
  await page.waitForSelector("#storybook-root > *");
  const fileButton = page.getByRole("button", { name: "ファイルを選択" });
  const fileStatus = page.getByText("選択されていません");
  const centers = await Promise.all(
    [fileButton, fileStatus].map(async (element) => {
      const box = await element.boundingBox();
      if (box === null) {
        throw new Error("Expected element bounding box");
      }
      return box.y + box.height / 2;
    }),
  );

  const [fileButtonCenter, fileStatusCenter] = centers;
  if (fileButtonCenter === undefined || fileStatusCenter === undefined) {
    throw new Error("Expected both element centers");
  }
  expect(Math.abs(fileButtonCenter - fileStatusCenter)).toBeLessThanOrEqual(1);
});

test("AppLayout keeps the left menu in the viewport while scrolling a long page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/iframe.html?id=applayout--default&viewMode=story");
  await page.waitForSelector("#storybook-root > *");
  await page.locator("main").evaluate((main) => {
    const longContent = document.createElement("div");
    longContent.style.height = "2000px";
    main.append(longContent);
  });

  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const menuBox = await page.locator("aside").boundingBox();
  if (menuBox === null) {
    throw new Error("Expected the desktop left menu to be visible");
  }
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.y).toBeGreaterThanOrEqual(0);
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(800);
});

for (const viewport of [390, 1440]) {
  test(`PermissionDenied aligns with PageHeading at ${viewport}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport, height: 844 });
    await page.goto("/iframe.html?id=permissiondenied--default&viewMode=story");
    await page.waitForSelector("#storybook-root h1");
    const permissionHeading = page.locator("#storybook-root h1").first();
    const permissionBox = await permissionHeading.evaluate((element) =>
      element.getBoundingClientRect(),
    );
    await expect(
      page.getByText(
        "テナントの Owner に、この画面を使う権限の付与を依頼してください。",
      ),
    ).toHaveCount(1);

    await page.goto("/iframe.html?id=pageheading--default&viewMode=story");
    await page.waitForSelector("#storybook-root h1");
    const pageHeading = page.locator("#storybook-root h1").first();
    const pageHeadingBox = await pageHeading.evaluate((element) =>
      element.getBoundingClientRect(),
    );

    expect(permissionBox.x).toBe(pageHeadingBox.x);
    expect(permissionBox.y).toBe(pageHeadingBox.y);
  });
}

type StorybookChannelGlobal = {
  __STORYBOOK_ADDONS_CHANNEL__?: {
    emit: (eventName: string, payload: unknown) => void;
  };
};

async function renderStoryWithArgs(
  page: Page,
  storyId: string,
  updatedArgs: Record<string, unknown>,
  expectedText: string,
): Promise<void> {
  await page.goto(`/iframe.html?id=${storyId}&viewMode=story`);
  await page.waitForSelector("#storybook-root > *");
  await page.evaluate(
    ({ storyId, updatedArgs }) => {
      const channel = (globalThis as unknown as StorybookChannelGlobal)
        .__STORYBOOK_ADDONS_CHANNEL__;
      if (channel === undefined) {
        throw new Error("Expected the Storybook addons channel");
      }
      channel.emit("updateStoryArgs", { storyId, updatedArgs });
    },
    { storyId, updatedArgs },
  );
  await expect(page.locator("#storybook-root")).toContainText(expectedText);
}

test("MarkdownText scrolls a long code line inside its code block at 390px", async ({
  page,
}) => {
  const longCodeLine = `const placeholder = "${"a".repeat(160)}";`;
  await page.setViewportSize({ width: 390, height: 844 });
  await renderStoryWithArgs(
    page,
    "markdowntext--document",
    { source: `Example:\n\n\`\`\`\n${longCodeLine}\n\`\`\`` },
    "const placeholder",
  );
  const codeBlock = page.locator("#storybook-root pre");
  await expect(codeBlock).toHaveCount(1);

  const pageWidths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(pageWidths.scrollWidth).toBeLessThanOrEqual(pageWidths.viewportWidth);

  const box = await codeBlock.boundingBox();
  if (box === null) {
    throw new Error("Expected the code block bounding box");
  }
  expect(box.x + box.width).toBeLessThanOrEqual(390);

  const scrolling = await codeBlock.evaluate((element) => {
    const overflowX = getComputedStyle(element).overflowX;
    const scrollWidth = element.scrollWidth;
    const clientWidth = element.clientWidth;
    element.scrollLeft = scrollWidth;
    return {
      overflowX,
      scrollWidth,
      clientWidth,
      scrolledLeft: element.scrollLeft,
    };
  });
  expect(scrolling.overflowX).toBe("auto");
  expect(scrolling.scrollWidth).toBeGreaterThan(scrolling.clientWidth);
  expect(scrolling.scrolledLeft).toBeGreaterThan(0);
});

test("UserInvitationAcceptForm wraps a long invitation e-mail address at 390px", async ({
  page,
}) => {
  const email =
    "invitee.with.a.long.local.part.for.layout.check@mail.example.test";
  await page.setViewportSize({ width: 390, height: 844 });
  await renderStoryWithArgs(
    page,
    "userinvitationacceptform--default",
    {
      invitation: {
        email,
        name: "Staff A",
        tenantName: "Example Co., Ltd.",
      },
    },
    email,
  );
  const emailElement = page
    .locator("#storybook-root dd")
    .filter({ hasText: email });
  await expect(emailElement).toHaveCount(1);

  const pageWidths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(pageWidths.scrollWidth).toBeLessThanOrEqual(pageWidths.viewportWidth);

  const box = await emailElement.boundingBox();
  if (box === null) {
    throw new Error("Expected the e-mail bounding box");
  }
  expect(box.x + box.width).toBeLessThanOrEqual(390);

  const clipping = await emailElement.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(clipping.scrollWidth).toBeLessThanOrEqual(clipping.clientWidth);
});
