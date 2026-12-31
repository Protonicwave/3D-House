// The designs of the house. Each has pictures of its own, and the app opens with the new one.

export const OPENS_WITH = "new";
// Where the pictures are, and what the phone remembers once all of them are saved. The first design keeps the
// addresses it always had, because phones hold its pictures under them.
const DESIGNS = {
  new: { folder: "pictures/new/", saved: "ghar-saved-new" },
  first: { folder: "pictures/", saved: "ghar-saved-4" },
};

/** What the app needs to know about a design, as render_app.py noted it. */
export async function factsOf(design, { fetch }) {
  const { folder, saved } = DESIGNS[design];
  const url = `${folder}facts.json`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return { ...(await response.json()), design, folder, saved };
}
