// Plain constants, kept apart from the zod schemas so the web app can import
// them without bundling the validation library.
export const LABELS = ["bug", "feature", "design", "research", "urgent", "chore"] as const;

export const THEMES = ["aurora", "sunset", "ocean", "forest", "candy", "midnight", "paper"] as const;

export const COVERS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "pink"] as const;

export const REACTIONS = ["👍", "🎉", "❤️", "🔥", "👀", "🚀", "😂", "💯"] as const;

export const ROLES = ["owner", "editor", "viewer"] as const;

export type Label = (typeof LABELS)[number];
export type Theme = (typeof THEMES)[number];
export type Cover = (typeof COVERS)[number];
