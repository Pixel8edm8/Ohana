import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import {
  addPerson,
  addTree,
  approveChange,
  editPerson,
  getPendingChanges,
  readXML,
  rejectChange,
  removePerson,
  submitChange,
} from "./xmlTools.js";
const app = express();
app.use(cors());
app.use(express.json());

function getUser(req: Request): string {
  return req.header("authorization")?.replace("Bearer ", "") || "placeholder-user";
}

type TreeParams = { treeId: string };
type PersonParams = TreeParams & { id: string };
type ChangeParams = TreeParams & { changeId: string };

function getTreeId(req: Request<TreeParams>): string {
  return req.params.treeId;
}

function isChangeType(value: unknown): value is "add" | "edit" | "delete" {
  return value === "add" || value === "edit" || value === "delete";
}

app.post("/api/trees", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tree = await addTree(getUser(req));
    res.status(201).json(tree);
  } catch (err) {
    next(err);
  }
});

app.get(
  "/api/trees/:treeId/people",
  async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
    try {
      const trees = await readXML();
      const tree = trees.find((item) => item["@_id"] === getTreeId(req));
      if (!tree) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.json(tree.person ?? []);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  "/api/trees/:treeId/people",
  async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
    try {
      const result = await addPerson(req.body, getTreeId(req));
      if (!result) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.patch(
  "/api/trees/:treeId/people/:id",
  async (req: Request<PersonParams>, res: Response, next: NextFunction) => {
    try {
      const result = await editPerson(req.params.id, req.body, getTreeId(req));
      if (!result) {
        res.status(404).json({ error: "Person not found" });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  "/api/trees/:treeId/people/:id",
  async (req: Request<PersonParams>, res: Response, next: NextFunction) => {
    try {
      if (!(await removePerson(req.params.id, getTreeId(req)))) {
        res.status(404).json({ error: "Person not found" });
        return;
      }
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  "/api/trees/:treeId/changes",
  async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
    try {
      const changes = await getPendingChanges(getTreeId(req));
      if (!changes) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.json(changes);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  "/api/trees/:treeId/changes",
  async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
    try {
      const { type, personId, data } = req.body as {
        type?: unknown;
        personId?: string | number;
        data?: Record<string, unknown>;
      };

      if (!isChangeType(type)) {
        res.status(400).json({ error: "Change type must be add, edit, or delete" });
        return;
      }

      if (type !== "add" && personId === undefined) {
        res.status(400).json({ error: "An existing person is required for this change type" });
        return;
      }

      const change = await submitChange(
        {
          type,
          personId,
          data,
          authorId: getUser(req),
        },
        getTreeId(req)
      );

      if (!change) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.status(201).json(change);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  "/api/trees/:treeId/changes/:changeId/approve",
  async (req: Request<ChangeParams>, res: Response, next: NextFunction) => {
    try {
      const result = await approveChange(req.params.changeId, getTreeId(req));
      if (result.status === "not_found") {
        res.status(404).json({ error: "Pending change not found" });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  "/api/trees/:treeId/changes/:changeId/reject",
  async (req: Request<ChangeParams>, res: Response, next: NextFunction) => {
    try {
      if (!(await rejectChange(req.params.changeId, getTreeId(req)))) {
        res.status(404).json({ error: "Pending change not found" });
        return;
      }
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : "Internal Server Error";
  res.status(500).json({ error: message });
});

app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
