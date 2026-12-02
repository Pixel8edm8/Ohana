import { useState, useEffect } from 'react';
import { loadDatabase } from '../api';

export interface Person {
  id: number;
  firstName: string | undefined;
  middlename: string | undefined;
  lastName: string | undefined;
  suffix: string | undefined;
  birthDate: string | undefined;
  deathDate: string | undefined;
  bio: string | undefined;
}

function formatFullName(person: Person): string {
  return [person.firstName, person.middlename, person.lastName, person.suffix]
    .filter(Boolean)
    .join(' ') || 'Unnamed Person';
}

export default function FamilyTree() {
  const [items, setItems] = useState<Person[]>([]);

  useEffect(() => {
    async function runDatabaseCycle() {
      const databaseStuff = await loadDatabase();
      setItems(databaseStuff);
    }
    runDatabaseCycle();
  }, []);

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