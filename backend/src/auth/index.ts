import { db } from "../db/index.js";
import { createAuth } from "./create-auth.js";

export const auth = createAuth(db);
