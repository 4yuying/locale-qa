// Screenshots are opt-in. Mask form values and explicitly private regions.
export function screenshotOptions(page, timeout = 30000) {
  return {
    timeout,
    mask: page.frames().map((frame) => frame.locator('input,textarea,select,[contenteditable],[data-private]'))
  };
}
