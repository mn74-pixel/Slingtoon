// Sharing a result: a picture of the board with the score on it, and a link.
//
// The board is painted by a second renderer that never receives the player's
// photo, so a face cannot leave the phone by this route. No server is involved:
// the system share sheet, or the clipboard, does the rest.
const WIDTH = 1200, HEIGHT = 630, BOARD = 470;

export function paintCard(surface, renderer, { title, score }) {
  // The board keeps its own strip and the words get theirs, so neither the
  // hero nor the goal ends up under the score.
  const picture = renderer.createSurface(WIDTH, BOARD);
  const board = new renderer.constructor(picture, renderer.model, renderer.createSurface);
  board.background = renderer.background;
  board.backgroundSource = renderer.backgroundSource;
  board.time = renderer.time;
  board.resizeView(WIDTH, BOARD, {}, 1);
  board.render();
  const ctx = surface.getContext("2d");
  ctx.fillStyle = "#19142d";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.drawImage(picture, 0, 0, WIDTH, BOARD);
  ctx.fillStyle = "#ffd35f";
  ctx.fillRect(0, BOARD, WIDTH, 6);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#5ce1bd";
  ctx.font = "900 32px system-ui, sans-serif";
  ctx.fillText(title.toUpperCase(), 54, 520, WIDTH - 108);
  ctx.fillStyle = "#ffd35f";
  ctx.font = "400 72px Impact, system-ui, sans-serif";
  ctx.fillText(score, 54, 598, 760);
  ctx.textAlign = "right";
  ctx.fillStyle = "#fff5d9";
  ctx.font = "900 34px system-ui, sans-serif";
  ctx.fillText("SLINGTOON", WIDTH - 54, 548);
  ctx.font = "700 24px system-ui, sans-serif";
  ctx.fillText("Przebijesz?", WIDTH - 54, 588);
  return surface;
}

async function cardFile(payload, renderer) {
  const surface = document.createElement("canvas");
  surface.width = WIDTH;
  surface.height = HEIGHT;
  paintCard(surface, renderer, payload);
  const blob = await new Promise((resolve) => surface.toBlob(resolve, "image/png"));
  return blob ? new File([blob], "slingtoon.png", { type: "image/png" }) : null;
}

export async function shareResult(payload, renderer) {
  const { text, url } = payload;
  const message = `${text}\n${url}`;
  if (navigator.share) {
    try {
      // A card that cannot be made is no reason to lose the share.
      const file = navigator.canShare ? await cardFile(payload, renderer).catch(() => null) : null;
      const files = file && navigator.canShare({ files: [file] }) ? [file] : null;
      // Several apps drop `url` when a file comes along, so the link is in the text.
      await navigator.share(files ? { text: message, files } : { text, url });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    return "copied";
  } catch {
    return "failed";
  }
}
