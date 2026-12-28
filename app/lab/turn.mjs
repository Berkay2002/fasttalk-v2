// Runs in the page: what a message says, without its source line and buttons.
export function said(el) {
  const copy = el.cloneNode(true);
  for (const extra of copy.querySelectorAll(
    ":scope > :is(small, details, button, .acts, .attached), figcaption",
  ))
    extra.remove();
  return copy.textContent;
}
