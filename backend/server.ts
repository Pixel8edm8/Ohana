import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import {
  addFamily,
  addPerson,
  addRelationship,
  addSuggestion,
  addTree,
  ALLOWED_RELATION_KINDS,
  DEFAULT_TREE_ID,
  editPerson,
  normalizeRelationKind,
  readXML,
  removeFamily,
  removePerson,
  removeRelationship,
  reviewSuggestion,
  writeXML,
  XML_PATH,
  type Person,
  type Relationship,
  type TreeSuggestion,
} from './xmlTools.js';

const PORT = Number(process.env.PORT ?? 3001);

export function createApp(filePath = XML_PATH) {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  // ==========================================================================
  // Preserved Existing Routes (`/api/family`, `/api/tree`, `/api/people`)
  // ==========================================================================

  app.get('/api/family', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.query.treeId === 'string' ? req.query.treeId : DEFAULT_TREE_ID;
      const xmlData = await readXML(filePath);
      const tree =
        xmlData.families.tree.find((t) => t.id === treeId) ?? xmlData.families.tree[0];

      res.status(200).json({
        members: tree?.people ?? [],
        relationships: tree?.relationships ?? [],
        suggestions: tree?.suggestions ?? [],
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/family', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const treeId = typeof req.body?.treeId === 'string' ? req.body.treeId : DEFAULT_TREE_ID;
      const xmlData = await readXML(filePath);
      const existing = xmlData.families.tree.find((t) => t.id === treeId);

      const saved = await addFamily(
        {
          id: treeId,
          name: typeof req.body?.name === 'string' ? req.body.name : existing?.name,
          people: Array.isArray(req.body?.members)
            ? (req.body.members as Person[])
            : Array.isArray(req.body?.people)
              ? (req.body.people as Person[])
              : (existing?.people ?? []),
          relationships: Array.isArray(req.body?.relationships)
            ? (req.body.relationships as Relationship[])
            : (existing?.relationships ?? []),
          suggestions: Array.isArray(req.body?.suggestions)
            ? (req.body.suggestions as TreeSuggestion[])
            : (existing?.suggestions ?? []),
        },
        filePath
      );

      res.status(200).json({
        members: saved.people,
        relationships: saved.relationships,
        suggestions: saved.suggestions,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/tree', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlData = await readXML(filePath);
      res.status(200).json(xmlData.families.tree);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tree', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = typeof req.body?.id === 'string' && req.body.id ? req.body.id : `tree-${Date.now()}`;
      const tree = await addTree(id, req.body?.name, filePath);
      res.status(201).json(tree);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/tree/:id', async (req: Request, res: Response, next: NextFunction) => {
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

  app.get('/api/people', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const xmlData = await readXML(filePath);
      res.status(200).json(xmlData.families.tree[0]?.people ?? []);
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

  app.put('/api/people/:id', async (req: Request, res: Response, next: NextFunction) => {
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

  app.delete('/api/people/:id', async (req: Request, res: Response, next: NextFunction) => {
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

      res.status(201).json({
        members: tree.people,
        relationships: tree.relationships,
        suggestions: tree.suggestions,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/relationships/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = decodeURIComponent(req.params.id ?? '');
      const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as {
        fromId?: string;
        toId?: string;
        kind?: string;
        treeId?: string;
      };

      const { tree, deletedCount } = await removeRelationship(
        { id, fromId: body.fromId, toId: body.toId, kind: body.kind },
        body.treeId ?? DEFAULT_TREE_ID,
        filePath
      );

      if (deletedCount === 0) {
        res.status(404).json({ error: `Relationship '${id}' not found in Ohana.xml.` });
        return;
      }

      res.status(200).json({
        members: tree.people,
        relationships: tree.relationships,
        suggestions: tree.suggestions,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/relationships', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as {
        id?: string;
        fromId?: string;
        toId?: string;
        kind?: string;
        treeId?: string;
      };

      const { tree, deletedCount } = await removeRelationship(
        { id: body.id, fromId: body.fromId, toId: body.toId, kind: body.kind },
        body.treeId ?? DEFAULT_TREE_ID,
        filePath
      );

      if (deletedCount === 0) {
        res.status(404).json({ error: 'Matching relationship not found in Ohana.xml.' });
        return;
      }

      res.status(200).json({
        members: tree.people,
        relationships: tree.relationships,
        suggestions: tree.suggestions,
      });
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
      res.status(201).json({
        members: tree.people,
        relationships: tree.relationships,
        suggestions: tree.suggestions,
      });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/suggestions/:id', async (req: Request, res: Response, next: NextFunction) => {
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

      res.status(200).json({
        members: tree.people,
        relationships: tree.relationships,
        suggestions: tree.suggestions,
      });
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