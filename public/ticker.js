// setInterval that skips its beat while the tab is hidden: polls, clocks and re-renders of a page
// nobody is looking at only burn battery and network. Clear it with clearInterval as usual.
export function setVisibleInterval(callback, delay) {
  return setInterval(() => {
    if (!document.hidden) callback();
  }, delay);
}
