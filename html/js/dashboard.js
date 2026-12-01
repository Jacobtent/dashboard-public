// Loads each embedded chart, shrinks it to fit the page width if it's too wide,
// and makes its frame exactly as tall as the chart (so there's no inner scrolling)

document.querySelectorAll("iframe.chart-frame").forEach(frame => {
  let busy = false;

  function fit() {
    if (busy) return;
    busy = true;
    try {
      const doc = frame.contentDocument;
      const root = doc.documentElement;
      root.style.overflow = "hidden";       // never show scrollbars inside the frame

      // Measure the chart at full size
      root.style.zoom = 1;
      const fullWidth  = Math.max(root.scrollWidth, doc.body.scrollWidth);
      const fullHeight = Math.max(root.scrollHeight, doc.body.scrollHeight);

      // Shrink it if it's wider than the frame (never enlarge)
      const scale = Math.min(1, frame.clientWidth / fullWidth);
      root.style.zoom = scale;

      // Make the frame as tall as the (shrunk) chart
      frame.style.height = Math.ceil(fullHeight * scale) + "px";
    } catch (err) {
      console.warn("Could not fit chart frame:", frame.dataset.src, err);
    }
    requestAnimationFrame(() => { busy = false; });
  }

  frame.addEventListener("load", () => {
    fit();
    // Re-fit if the chart redraws or the window is resized
    new ResizeObserver(fit).observe(frame.contentDocument.body);
    window.addEventListener("resize", fit);
  });

  frame.src = frame.dataset.src;
});