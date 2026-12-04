
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { FamilyTreeView } from './FamilyTreeView'
import type { Member, Relationship } from '../types/family'
const MEMBER_KEY = 'ohana-family-members-v1'
const RELATION_KEY = 'ohana-family-relationships-v1'

function readStored<T,>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? (JSON.parse(value) as T) : fallback
  } catch {
    return fallback
  }
}
export default function CollaboratorView() {
  const { treeId = '' } = useParams<{ treeId: string }>()
  const [members] = useState<Member[]>(() =>
    readStored(MEMBER_KEY, [])
  )
  const [relationships] = useState<Relationship[]>(() =>
    readStored(RELATION_KEY, [])
  )
  if (!treeId || !/^\d+$/.test(treeId)) {
    return (
      <div style={{ padding: 24 }}>
        <h2>Family Tree Not Found</h2>
        <p>This link does not contain a valid backend tree ID.</p>
      </div>
    )
  }
  return (
    <div style={{ padding: 24 }}>
      <h1>Family Tree</h1>
      <p>You are viewing this tree as a collaborator.</p>
      <FamilyTreeView
        members={members}
        relationships={relationships}
        treeId={treeId}
      />
    </div>
  )
}
