// Keep Svelte intro/outro completion events, without allocating animation frames.
function instant() {
  return { duration: 0 };
}

export { instant as fade, instant as fly, instant as scale, instant as slide, instant as flip };
