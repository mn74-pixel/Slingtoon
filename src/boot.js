// The game is a few dozen small files. On a weak connection one of them can be
// lost, and then no other script runs: the loading screen would stay forever.
// This one stands alone, so it is still there to offer another go.
window.setTimeout(() => {
  const loading = document.querySelector("#loadingPanel");
  if (!loading || loading.classList.contains("is-hidden")) return;
  loading.lastElementChild.textContent = "Coś ugrzęzło po drodze. Dotknij, aby spróbować jeszcze raz.";
  loading.addEventListener("click", () => window.location.reload());
}, 12_000);
