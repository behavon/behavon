/**
 * Copies text to clipboard with graceful fallback for Tauri WebView and non-HTTPS contexts.
 *
 * Resolves to whether a copy was reported as done; it does not reject. The fallback puts a temporary
 * textarea in the document, and that textarea is removed again whether the copy worked, failed or threw.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    // Reading navigator.clipboard can itself throw where the page may not use it.
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clipboard && typeof clipboard.writeText === "function") {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to textarea + execCommand fallback.
  }
  if (typeof document === "undefined" || !document.body) return false;
  const previouslyFocused = document.activeElement;
  let textarea: HTMLTextAreaElement | undefined;
  try {
    textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    return typeof document.execCommand === "function" ? document.execCommand("copy") : false;
  } catch {
    return false;
  } finally {
    textarea?.remove();
    // select() may have moved focus to the textarea; give it back to where it was.
    if (
      previouslyFocused instanceof HTMLElement &&
      previouslyFocused.isConnected &&
      document.activeElement !== previouslyFocused
    ) {
      try {
        previouslyFocused.focus();
      } catch {
        // Focus is a courtesy; the copy result stands.
      }
    }
  }
}
