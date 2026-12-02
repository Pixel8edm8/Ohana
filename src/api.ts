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

interface ApiPerson {
  "@_id": string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  bio?: string;
}

export interface Tree {
  id: number;
}

export interface PersonInput {
  firstName: string;
  lastName: string;
  middleName?: string;
  suffix?: string;
  birthDate?: string;
  deathDate?: string;
  bio?: string;
}

const treesApiUrl = 'http://localhost:3000/api/trees';

export async function loadDatabase(treeId: string | number): Promise<Person[]> {
  try {
    const response = await fetch(`${treesApiUrl}/${treeId}/people`);
    if (!response.ok) throw new Error(`Failed to load people (${response.status})`);

    const people = await response.json() as ApiPerson[];
    return people.map((person) => ({
      id: Number(person['@_id']),
      firstName: person.firstName,
      middlename: person.middleName,
      lastName: person.lastName,
      suffix: person.suffix,
      birthDate: person.birthDate,
      deathDate: person.deathDate,
      bio: person.bio,
    }));
  } catch (error) {
    console.error('Failed to acquire data:', error);
    return [];
  }
}

export async function addTree(): Promise<Tree> {
  const response = await fetch(treesApiUrl, { method: 'POST' });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to create tree (${response.status})`);
  }

  const tree = await response.json() as { "@_id": string };
  return { id: Number(tree['@_id']) };
}

export async function sendToBackend(
  treeId: string | number,
  data: PersonInput
): Promise<void> {
  const response = await fetch(`${treesApiUrl}/${treeId}/people`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
    throw new Error(result.error ?? result.message ?? `Failed to save person (${response.status})`);
  }
}
