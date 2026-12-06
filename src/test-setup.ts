import '@testing-library/jest-dom/vitest';
window.scrollTo = () => {};
// jsdom has no media playback: the rest sound just resolves.
window.HTMLMediaElement.prototype.play = function play() {
  return Promise.resolve();
};
window.HTMLMediaElement.prototype.pause = function pause() {};
