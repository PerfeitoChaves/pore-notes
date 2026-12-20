// Opens a new, empty page in the app under test and leaves its title focused.
// The page load can settle before the app has finished starting (it reads IndexedDB and
// mounts the welcome page first), and a shortcut pressed then is lost, after which the
// test types into the welcome page. So: wait for the app, press, and confirm a fresh page.
export async function newPage(page, key = 'Alt+n') {
  await page.locator('.title-input').first().waitFor({ timeout: 30000 });
  const fresh = () => page.waitForFunction(() => {
    const el = document.activeElement;
    return !!el && el.classList.contains('title-input') && el.value === '';
  }, null, { timeout: 4000 });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.keyboard.press(key);
    try {
      await fresh();
      return;
    } catch {
      // the key came too early; press it again
    }
  }
  throw new Error(`${key} did not open a new page`);
}
