import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import {
  authorizeMutation,
  isOwner,
  PLACEHOLDER_ADMIN_ID,
  resolveCaller,
  type Caller,
  type TokenVerifier,
} from "./auth.js";
import {
  addPerson,
  addTree,
  approveChange,
  DEFAULT_TREE_ID,
  deleteRelationship,
  deriveRelationships,
  editPerson,
  getPendingChanges,
  importTrees,
  isPositiveInteger,
  parseOhanaImport,
  readXML,
  rejectChange,
  removeFamily,
  removePerson,
  setRelationship,
  submitChange,
  writeXML,
  XML_PATH,
  type FamilyTree,
  type Person,
  type RelationKind,
} from "./xmlTools.js";

const PORT = 3000;

type TreeParams = { treeId: string };
type PersonParams = TreeParams & { id: string };
type ChangeParams = TreeParams & { changeId: string };

function getTreeId(req: Request<TreeParams>): string {
  return req.params.treeId;
}

// Relationships are DERIVED from the person ID links (spouseID, parent1ID,
// parent2ID) — they are never stored. The payload also carries the tree's
// owner hash and whether the caller owns this tree, so the frontend can
// decide what the signed-in user may do.
function treePayload(tree: FamilyTree, caller?: Caller) {
  return {
    members: tree.people,
    relationships: deriveRelationships(tree),
    adminUserId: tree.adminUserId,
    isOwner: caller ? isOwner(tree, caller) : false,
  };
}

const RELATION_KINDS: RelationKind[] = ['Parent', 'Child', 'Spouse'];

const PLACEHOLDER_CALLER: Caller = { adminId: PLACEHOLDER_ADMIN_ID, authenticated: false };

export function createApp(
  filePath = XML_PATH,
  options?: { verifyIdToken?: TokenVerifier },
): Express {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(express.text({ type: "application/xml" }));

  if (!process.env.GOOGLE_CLIENT_ID && !options?.verifyIdToken) {
    console.warn(
      '[ohana-auth] GOOGLE_CLIENT_ID is not set: ID tokens cannot be verified, so every caller is treated as placeholder-user and ownership is not enforced. Set GOOGLE_CLIENT_ID (same value as VITE_GOOGLE_CLIENT_ID) to enforce ownership.',
    );
  }

  // Reads are public (anyone with the link may view and suggest); a bad
  // token never blocks a read, it just reads as the placeholder.
  async function callerForRead(req: Request): Promise<Caller> {
    try {
      return await resolveCaller(req, options?.verifyIdToken);
    } catch {
      return PLACEHOLDER_CALLER;
    }
  }

  function treeIdFromRequest(req: Request): string {
    return (
      (req.params as { treeId?: string }).treeId ??
      (typeof req.body?.treeId === 'string' ? req.body.treeId : undefined) ??
      (typeof req.query.treeId === 'string' ? req.query.treeId : undefined) ??
      DEFAULT_TREE_ID
    );
  }

  // Guards every mutation: only the tree's owner may change it. An
  // unclaimed tree (adminUserId 'placeholder-user') is claimed by the first
  // signed-in caller who acts on it; a caller who never signed in may
  // mutate an unclaimed tree (dev mode) but never a claimed one. A mutation
  // on a tree that does not exist yet creates it, owned by the caller when
  // they are signed in.
  async function requireTreeOwner(req: Request, res: Response, next: NextFunction) {
    try {
      const caller = await resolveCaller(req, options?.verifyIdToken);
      const treeId = treeIdFromRequest(req);
      const data = await readXML(filePath);
      let tree = data.families.tree.find((t) => t.id === treeId);
      if (!tree) {
        tree = {
          id: treeId,
          adminUserId: caller.authenticated ? caller.adminId : PLACEHOLDER_ADMIN_ID,
          people: [],
        };
        data.families.tree.push(tree);
        await writeXML(data, filePath);
      } else {
        const decision = authorizeMutation(tree, caller);
        if (decision.allowed === false) {
          res.status(403).json({ error: decision.reason });
          return;
        }
        if (decision.claimed) {
          await writeXML(data, filePath);
        }
      }
      res.locals.caller = caller;
      res.locals.tree = tree;
      next();
    } catch (err) {
      next(err);
    }
  }

  // --------------------------------------------------------------------------
  // Trees
  // --------------------------------------------------------------------------

  app.post("/api/trees", async (req: Request, res: Response, next: NextFunction) => {
    try {
      // The creator owns the tree from the first moment.
      const caller = await resolveCaller(req, options?.verifyIdToken);
      const tree = await addTree(caller.adminId, filePath);
      res.status(201).json(tree);
    } catch (err) {
      next(err);
    }
  });

  // List every tree as a summary: id, how many people it holds, how many
  // suggestions are waiting, and whether the caller owns it. No member data
  // leaves here — the tree manager only needs the counts. One admin can own
  // many trees; there is no per-admin limit (see xmlTools.addTree).
  app.get("/api/trees", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlData = await readXML(filePath);
      const caller = await callerForRead(req);
      res.json(
        xmlData.families.tree.map((t) => ({
          id: t.id,
          memberCount: t.people.length,
          pendingCount: t.pendingChanges?.length ?? 0,
          isOwner: isOwner(t, caller),
        })),
      );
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
        res.json(treePayload(tree, await callerForRead(req)));
      } catch (err) {
        next(err);
      }
    }
  );

  app.get("/api/family", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlData = await readXML(filePath);
      const tree =
        xmlData.families.tree.find((t) => t.id === DEFAULT_TREE_ID) ??
        xmlData.families.tree[0];
      if (!tree) {
        res.status(404).json({ error: "Family tree not found" });
        return;
      }
      res.json(treePayload(tree, await callerForRead(req)));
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
    requireTreeOwner,
    async (req: Request<TreeParams>, res: Response, next: NextFunction) => {
      try {
        const { person } = await addPerson(req.body as Partial<Person>, getTreeId(req), filePath);
        res.status(201).json(person);
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    "/api/trees/:treeId/people/:id",
    requireTreeOwner,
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
    requireTreeOwner,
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

  // Full-document XML import used by the frontend's sendToBackend(). The
  // document is validated against Ohana.xsd before anything is written;
  // an invalid document is rejected with 400. A tree that already exists
  // and is owned by someone else cannot be overwritten by this import.
  app.post("/api/trees/import", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlText = typeof req.body === 'string' ? req.body : '';
      if (!xmlText.trim()) {
        res.status(400).json({ error: "Empty XML payload." });
        return;
      }
      const caller = await resolveCaller(req, options?.verifyIdToken);
      const incoming = parseOhanaImport(xmlText);
      const current = await readXML(filePath);
      for (const tree of incoming) {
        const existing = current.families.tree.find((t) => t.id === tree.id);
        if (existing && existing.adminUserId !== PLACEHOLDER_ADMIN_ID && !isOwner(existing, caller)) {
          res.status(403).json({ error: `Tree ${tree.id} is owned by someone else and cannot be overwritten by this import.` });
          return;
        }
        // An unclaimed imported tree is claimed by the signed-in importer.
        if (tree.adminUserId === PLACEHOLDER_ADMIN_ID && caller.authenticated) {
          tree.adminUserId = caller.adminId;
        }
      }
      const imported = await importTrees(incoming, filePath);
      res.status(200).json(treePayload(imported[0], caller));
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Refusing to write invalid Ohana XML')) {
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message.startsWith('Import payload')) {
        res.status(400).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // --------------------------------------------------------------------------
  // Collaborator change proposals (PendingChange flow). Stored as
  // <pendingChanges><change .../> per Ohana.xsd; a change is addressed by
  // its index in that list. Anyone with the link may suggest; only the
  // owner may approve or deny.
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
        const { type, personId, data } = req.body as {
          type?: unknown;
          personId?: string | number;
          data?: Record<string, unknown>;
        };

        if (type !== "add" && type !== "edit" && type !== "delete") {
          res.status(400).json({ error: "Change type must be 'add', 'edit', or 'delete'." });
          return;
        }
        if (type !== "add" && personId === undefined) {
          res.status(400).json({ error: "An existing person is required for this change type" });
          return;
        }
        if (personId !== undefined && !isPositiveInteger(String(personId))) {
          res.status(400).json({ error: "personId must be a positive integer." });
          return;
        }

        const change = await submitChange(
          {
            type: type as "add" | "edit" | "delete",
            personId,
            data,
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
    requireTreeOwner,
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
    requireTreeOwner,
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
  // Relationships — links are ID fields on the people, not records. Setting
  // one writes spouseID / parent1ID / parent2ID; deleting one clears them.
  // Only Parent, Child, and Spouse exist; anything else is a 400.
  // --------------------------------------------------------------------------

  app.post('/api/relationships', requireTreeOwner, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { fromId, toId, kind } = req.body as {
        fromId?: unknown;
        toId?: unknown;
        kind?: unknown;
      };
      if (
        typeof fromId !== 'string' ||
        typeof toId !== 'string' ||
        typeof kind !== 'string' ||
        !(RELATION_KINDS as string[]).includes(kind)
      ) {
        res.status(400).json({
          error: `Relationship requires fromId, toId, and kind in [${RELATION_KINDS.join(', ')}].`,
        });
        return;
      }

      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const tree = res.locals.tree as FamilyTree;
      if (!tree.people.some((p) => p.id === fromId) || !tree.people.some((p) => p.id === toId)) {
        res.status(404).json({ error: "Both people must exist in the tree." });
        return;
      }

      const updated = await setRelationship(fromId, toId, kind as RelationKind, treeId, filePath);
      if (!updated) {
        res.status(400).json({ error: 'Could not add relationship: both parent slots may already be filled.' });
        return;
      }
      res.status(201).json(treePayload(updated, res.locals.caller as Caller));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/relationships', requireTreeOwner, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const fromId = typeof req.query.fromId === 'string' ? req.query.fromId : '';
      const toId = typeof req.query.toId === 'string' ? req.query.toId : '';
      const kind = typeof req.query.kind === 'string' ? req.query.kind : '';
      if (!fromId || !toId || !(RELATION_KINDS as string[]).includes(kind)) {
        res.status(400).json({
          error: `Delete requires fromId, toId, and kind in [${RELATION_KINDS.join(', ')}].`,
        });
        return;
      }
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const { tree, deleted } = await deleteRelationship(fromId, toId, kind as RelationKind, treeId, filePath);
      if (!deleted) {
        res.status(404).json({ error: 'Relationship not found in Ohana.xml.' });
        return;
      }
      res.status(200).json(treePayload(tree, res.locals.caller as Caller));
    } catch (err) {
      next(err);
    }
  });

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

  app.post('/api/people', requireTreeOwner, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const { tree } = await addPerson(req.body as Partial<Person>, treeId, filePath);
      res.status(201).json(tree.people);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/people/:id', requireTreeOwner, async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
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

  app.delete('/api/people/:id', requireTreeOwner, async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const { tree, removed } = await removePerson(req.params.id, treeId, filePath);
      if (!removed) {
        res.status(404).json({ error: `Person '${req.params.id}' not found.` });
        return;
      }
      res.status(200).json(treePayload(tree, res.locals.caller as Caller));
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/tree/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      // The tree id is the route param here, so ownership is checked inline.
      const caller = await resolveCaller(req, options?.verifyIdToken);
      const data = await readXML(filePath);
      const tree = data.families.tree.find((t) => t.id === req.params.id);
      if (!tree) {
        res.status(404).json({ error: `Tree '${req.params.id}' not found.` });
        return;
      }
      const decision = authorizeMutation(tree, caller);
      if (decision.allowed === false) {
        res.status(403).json({ error: decision.reason });
        return;
      }
      if (decision.claimed) {
        await writeXML(data, filePath);
      }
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

  // Preserved centralized error middleware. An invalid/expired token is a
  // 401 (sign in again); everything else stays a 500.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    if ((err as NodeJS.ErrnoException).code === 'UNAUTHORIZED') {
      res.status(401).json({ error: message });
      return;
    }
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
