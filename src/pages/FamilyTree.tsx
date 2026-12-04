import { useState, useEffect } from 'react';
import { loadDatabase, type Person } from '../api';

function formatFullName(person: Person): string {
  return [person.firstName, person.middlename, person.lastName, person.suffix]
    .filter(Boolean)
    .join(' ') || 'Unnamed Person';
}

export default function FamilyTree() {
  const [items, setItems] = useState<Person[]>([]);
  const treeId = new URLSearchParams(window.location.search).get('treeId');

  useEffect(() => {
    if (!treeId) return;

    async function runDatabaseCycle() {
      const databaseStuff = await loadDatabase(treeId!);
      setItems(databaseStuff);
    }
    runDatabaseCycle();
  }, [treeId]);

  return (
    <div>
      <h1>Items List From Database</h1>
      <ul id="person-display-list">
        {items.map((person) => (
          <li key={person.id}>
            {formatFullName(person)} - {person.birthDate ?? 'N/A'} - {person.deathDate ?? 'Present'}
          </li>
        ))}
      </ul>
    </div>
  );
}