
import { FamilyTreeView } from './FamilyTreeView'
import { useParams } from 'react-router-dom'

export default function CollaboratorView() {
  const { treeId = '' } = useParams<{ treeId: string }>()
  if (!treeId || !(/^\d+$/.test(treeId))) {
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
      <FamilyTreeView treeId={treeId} showSuggestAdd showSuggestLink />
    </div>
  )
}
