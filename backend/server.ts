import express from "express";
import type { Request, Response, NextFunction } from "express";
import cors from "cors";
import {
  readXML,
  addPerson,
  editPerson,
  removePerson,
} from "./xmlTools.js";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/people", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await readXML();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post("/api/people", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await addPerson(req.body);
    res.status(201).json(result ?? { message: "Person added" });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/people/:id", async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const result = await editPerson(req.params.id, req.body);
    res.json(result ?? { message: "Person updated" });
  } catch (err) {
    next(err);
  }
});

app.delete("/api/people/:id", async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const result = await removePerson(req.params.id);
    res.json(result ?? { message: "Person removed" });
  } catch (err) {
    next(err);
  }
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : "Internal Server Error";
  res.status(500).json({ error: message });
});

app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});

//Load People GET /api/people JSON returned by loadFamily()
//Add Person POST /api/people JSON body with person data returned by addPerson()
//Edit Person PATCH /api/people/:id JSON body with changes returned by editPerson()
//Remove Person DELETE /api/people/:id returned by removePerson()

//can connect to http://localhost:3000/api/people

//Invoke-RestMethod -Uri http://localhost:3000/api/people -Method Post -ContentType "application/json" -Body '{"firstName":"Sam","lastName":"Example","birthDate":"01/15/1990","bio":"Added from terminal"}'

//Invoke-RestMethod -Uri "http://localhost:3000/api/people/1" -Method Delete

//Invoke-RestMethod http://localhost:3000/api/people

//Invoke-RestMethod -Uri "http://localhost:3000/api/people/1" -Method Patch -ContentType "application/json" -Body '{"firstName":"Sam","lastName":"Example","bio":"Updated bio"}'