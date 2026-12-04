import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import {
  addPerson,
  addRelationship,
  addSuggestion,
  addTree,
  ALLOWED_RELATION_KINDS,
  approveChange,
  DEFAULT_TREE_ID,
  editPerson,
  getPendingChanges,
  importOhanaXml,
  normalizeRelationKind,
  readXML,
  rejectChange,
  removeFamily,
  removePerson,
  removeRelationship,
  reviewSuggestion,
  submitChange,
  XML_PATH,
  type FamilyTree,
  type Person,
  type Relationship,
  type TreeSuggestion,
} from "./xmlTools.js";

const PORT = 3000;

function getUser(req: Request): string {
  return req.header("authorization")?.replace("Bearer ", "") || "placeholder-user";
}

type TreeParams = { treeId: string };
type PersonParams = TreeParams & { id: string };
type ChangeParams = TreeParams & { changeId: string };

function getTreeId(req: Request<TreeParams>): string {
  return req.params.treeId;
}

function treePayload(tree: FamilyTree) {
  return {
    members: tree.people,
    relationships: tree.relationships,
    suggestions: tree.suggestions,
  };
}

export function createApp(filePath = XML_PATH): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(express.text({ type: "application/xml" }));

  // --------------------------------------------------------------------------
  // Trees (dev / PR #44 API, preserved)
  // --------------------------------------------------------------------------

  app.post("/api/trees", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tree = await addTree(getUser(req), filePath);
      res.status(201).json(tree);
    } catch (err) {
      next(err);
    }
  });

  // One-tree payload used by FamilyTreeView's fetchFamilyDatabaseData().
  app.get(
    "/api/trees/:treeId",
    async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
      try {
        const xmlData = await readXML(filePath);
        const tree = xmlData.families.tree.find((t) => t.id === getTreeId(req));
        if (!tree) {
          res.status(404).json({ error: "Family tree not found" });
          return;
        }
        res.json(treePayload(tree));
      } catch (err) {
        next(err);
      }
    }
  );

  app.get("/api/family", async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlData = await readXML(filePath);
      const tree =
        xmlData.families.tree.find((t) => t.id === DEFAULT_TREE_ID) ??
        xmlData.families.tree[0];
      if (!tree) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.json(treePayload(tree));
    } catch (err) {
      next(err);
    }
  });

  app.get(
    "/api/trees/:treeId/people",
    async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
      try {
        const xmlData = await readXML(filePath);
        const tree = xmlData.families.tree.find((t) => t.id === getTreeId(req));
        if (!tree) {
          res.status(404).json({ error: "Family tree not found" });
          return;
        }
        res.json(tree.people);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/trees/:treeId/people",
    async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
      try {
        const tree = await addPerson(req.body as Person, getTreeId(req), filePath);
        const person = tree.people.find((p) => p.id === (req.body as Person).id);
        res.status(201).json(person ?? tree.people);
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    "/api/trees/:treeId/people/:id",
    async (req: Request<PersonParams>, res: Response, next: NextFunction) => {
      try {
        const tree = await editPerson(req.params.id, req.body as Partial<Person>, getTreeId(req), filePath);
        if (!tree) {
          res.status(404).json({ error: "Person not found" });
          return;
        }
        res.json(tree.people.find((p) => p.id === req.params.id));
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete(
    "/api/trees/:treeId/people/:id",
    async (req: Request<PersonParams>, res: Response, next: NextFunction) => {
      try {
        const { removed } = await removePerson(req.params.id, getTreeId(req), filePath);
        if (!removed) {
          res.status(404).json({ error: "Person not found" });
          return;
        }
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    }
  );

  // Full-document XML import used by the frontend's sendToBackend().
  app.post("/api/trees/import", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlText = typeof req.body === 'string' ? req.body : '';
      if (!xmlText.trim()) {
        res.status(400).json({ error: "Empty XML payload." });
        return;
      }
      const imported = await importOhanaXml(xmlText, filePath);
      res.status(200).json(treePayload(imported[0]));
    } catch (err) {
      next(err);
    }
  });

  // --------------------------------------------------------------------------
  // Collaborator change proposals (PendingChange flow, dev / PR #44 API)
  // --------------------------------------------------------------------------

  app.get(
    "/api/trees/:treeId/changes",
    async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
      try {
        const changes = await getPendingChanges(getTreeId(req), filePath);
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
        const { type, personId, data, reason } = req.body as {
          type?: unknown;
          personId?: string | number;
          data?: Record<string, unknown>;
          reason?: string;
        };

        if (type !== "add" && type !== "edit" && type !== "delete") {
          res.status(400).json({ error: "Change type must be 'add', 'edit', or 'delete'." });
          return;
        }
        if (type !== "add" && personId === undefined) {
          res.status(400).json({ error: "An existing person is required for this change type" });
          return;
        }

        const change = await submitChange(
          {
            type: type as "add" | "edit" | "delete",
            personId,
            data,
            reason,
            authorId: getUser(req),
          },
          getTreeId(req),
          filePath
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
        const result = await approveChange(req.params.changeId, getTreeId(req), filePath);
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
        if (!(await rejectChange(req.params.changeId, getTreeId(req), filePath))) {
          res.status(404).json({ error: "Pending change not found" });
          return;
        }
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    }
  );

  // --------------------------------------------------------------------------
  // Legacy people routes (branch API, treeId via body/query, default tree)
  // --------------------------------------------------------------------------

  app.get('/api/people', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const xmlData = await readXML(filePath);
      const tree = xmlData.families.tree.find((t) => t.id === treeId) ?? xmlData.families.tree[0];
      res.status(200).json(tree?.people ?? []);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/people', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const tree = await addPerson(req.body as Person, treeId, filePath);
      res.status(201).json(tree.people);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/people/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const updated = await editPerson(req.params.id, req.body as Partial<Person>, treeId, filePath);
      if (!updated) {
        res.status(404).json({ error: `Person '${req.params.id}' not found.` });
        return;
      }
      res.status(200).json(updated.people);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/people/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const { tree, removed } = await removePerson(req.params.id, treeId, filePath);
      if (!removed) {
        res.status(404).json({ error: `Person '${req.params.id}' not found.` });
        return;
      }
      res.status(200).json({ members: tree.people, relationships: tree.relationships });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/tree/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const removed = await removeFamily(req.params.id, filePath);
      if (!removed) {
        res.status(404).json({ error: `Tree '${req.params.id}' not found.` });
        return;
      }
      res.status(200).json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ==========================================================================
  // Minimal Additions: Relationship Deletion & Collaborator Suggestions
  // ==========================================================================

  app.post('/api/relationships', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rel = req.body as Relationship;
      const kind = normalizeRelationKind(rel?.kind);
      if (!rel?.fromId || !rel?.toId || !kind) {
        res.status(400).json({
          error: `Relationship requires fromId, toId, and kind in [${ALLOWED_RELATION_KINDS.join(', ')}].`,
        });
        return;
      }

      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const tree = await addRelationship(
        {
          id: rel.id || `rel-${Date.now()}`,
          fromId: rel.fromId,
          toId: rel.toId,
          kind,
          type: kind,
          notes: rel.notes,
        },
        treeId,
        filePath
      );

      if (!tree) {
        res.status(400).json({ error: 'Could not add relationship.' });
        return;
      }
      res.status(201).json(treePayload(tree));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/relationships/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const { tree, deletedCount } = await removeRelationship(
        { id: req.params.id },
        treeId,
        filePath
      );

      if (deletedCount === 0) {
        res.status(404).json({ error: `Relationship '${req.params.id}' not found in Ohana.xml.` });
        return;
      }

      res.status(200).json(treePayload(tree));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/suggestions', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const xmlData = await readXML(filePath);
      const tree =
        xmlData.families.tree.find((t) => t.id === treeId) ?? xmlData.families.tree[0];
      res.status(200).json(tree?.suggestions ?? []);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/suggestions', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const incoming = req.body as Partial<TreeSuggestion> & { treeId?: string };
      if (incoming.action === 'add-relationship') {
        const kind = normalizeRelationKind(incoming.relationship?.kind);
        if (!kind) {
          res.status(400).json({
            error: `Suggested relationship kind must be one of: ${ALLOWED_RELATION_KINDS.join(', ')}.`,
          });
          return;
        }
        incoming.relationship = { ...incoming.relationship, kind, type: kind };
      }

      const suggestion: TreeSuggestion = {
        id: incoming.id || `sug-${Date.now()}`,
        action: incoming.action ?? 'add-member',
        status: 'pending',
        submittedBy: incoming.submittedBy?.trim() || 'Collaborator',
        createdAt: incoming.createdAt || new Date().toISOString(),
        notes: incoming.notes,
        member: incoming.member,
        relationship: incoming.relationship,
      };

      const tree = await addSuggestion(suggestion, incoming.treeId ?? DEFAULT_TREE_ID, filePath);
      res.status(201).json(treePayload(tree));
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/suggestions/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const status = req.body?.status;
      if (status !== 'approved' && status !== 'rejected') {
        res.status(400).json({ error: "Status must be 'approved' or 'rejected'." });
        return;
      }

      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const tree = await reviewSuggestion(req.params.id, status, treeId, filePath);
      if (!tree) {
        res.status(404).json({ error: `Suggestion '${req.params.id}' not found.` });
        return;
      }

      res.status(200).json(treePayload(tree));
    } catch (err) {
      next(err);
    }
  });

  // Preserved centralized error middleware
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}

export const app = createApp();

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => {
    console.log(`Ohana server listening on http://localhost:${PORT}`);
  });
}