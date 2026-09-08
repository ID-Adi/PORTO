import { createServer } from "node:http";

// Isolated browser-test data. Never imported by the application.
const settings = {
  id: 1,
  profileName: "Prasetya Adi Wijaya",
  profileTitle: "Creative thinking. Engineered systems.",
  avatarUrl: "/avatar.png",
  logoUrl: null,
};
const post = {
  id: 1,
  slug: "architecture-without-the-wait",
  title: "Architecture without the wait",
  description:
    "A field note on building interfaces that stay useful, even when the network does not.",
  category: "global",
  published: true,
  meta: '["Engineering", "Performance"]',
  publishedAt: "2026-09-01T00:00:00Z",
  createdAt: "2026-09-01T00:00:00Z",
  coverUrl: "/og-default.png",
  content:
    "## A readable beginning\n\nThe page should be useful before the effects arrive.\n\n![A diagram](/og-default.png)\n\n## A stable middle\n\n| State | Result |\n| --- | --- |\n| Slow network | Readable content |\n\n```js\nconst ready = true;\n```\n\n## Keep exploring\n\n" +
    "A considered interface leaves room to read and explore. ".repeat(100),
};
post.meta = "Engineering, Performance";
const posts = [
  post,
  {
    ...post,
    id: 2,
    slug: "a-quiet-interface",
    title: "A quiet interface",
    coverUrl: null,
  },
  {
    ...post,
    id: 3,
    slug: "learning-in-public",
    title: "Learning in public",
    category: "learning",
  },
];
const home = {
  settings,
  overview: [
    {
      id: 1,
      position: "lead",
      icon: "code",
      value: "Design Engineer",
      kind: "text",
      copyable: false,
      note: null,
      sortOrder: 0,
    },
  ],
  socials: [],
  skills: [],
  blog: posts,
  experience: [],
  projects: [],
  bookmarks: [],
};
createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Content-Type", "application/json");
  if (req.method === "OPTIONS") return res.end();
  const path = url.pathname.replace("/api/public/", "");
  if (path.includes("unavailable")) {
    res.statusCode = 503;
    return res.end('{"error":"Unavailable"}');
  }
  if (path.includes("timeout"))
    await new Promise((resolve) => setTimeout(resolve, 6000));
  let data = [];
  if (path === "home") data = home;
  else if (path === "site-settings") data = settings;
  else if (path === "blog")
    data = posts
      .filter(
        (p) =>
          !url.searchParams.has("category") ||
          p.category === url.searchParams.get("category"),
      )
      .map(({ content, ...p }) => p);
  else if (path.startsWith("blog/"))
    data = posts.find((p) => p.slug === path.slice(5)) ?? null;
  else if (path === "command") data = { blog: posts, skills: [], socials: [] };
  else if (url.pathname.includes("auth")) data = null;
  else if (url.pathname.includes("trpc")) data = [{ result: { data: null } }];
  res.end(JSON.stringify(data));
}).listen(4002, "127.0.0.1", () =>
  console.log("Public fixture: http://127.0.0.1:4002"),
);
