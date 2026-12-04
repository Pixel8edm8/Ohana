
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { FamilyTreeView } from './FamilyTreeView'
import type { Member, Relationship } from '../types/family'
const MEMBER_KEY = 'ohana-family-members-v1'
const RELATION_KEY = 'ohana-family-relationships-v1'
const TREE_ID_KEY = 'ohana-family-tree-id-v1'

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
  const savedTreeId = localStorage.getItem(TREE_ID_KEY)
  if (treeId !== savedTreeId) {
    return (
      <div style={{ padding: 24 }}>
        <h2>Family Tree Not Found</h2>
        <p>This link does not match the family tree stored in this browser.</p>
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
