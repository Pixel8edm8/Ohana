import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight, BookOpen, Check, ChevronDown,
  GitBranch, Link2, Pencil, Plus, Search, Share2, Trash2,
  Users, UserRound, X,
} from 'lucide-react'
import type { Connection } from '@xyflow/react'
import { addTree, addPersonToTree, addRelationshipToTree, approveChange, deletePersonFromTree, fetchFamilyDatabaseData, fetchPendingChanges, rejectChange, updatePersonInTree } from '../api'
import { submitLinkSuggestion } from '../services/suggestionService'
import NotLoggedIn from '../components/NotLoggedIn'
import { clearIdToken, getProfile, isTokenExpired, signOut, type GoogleProfile } from '../auth'
import { FamilyTreeView } from './FamilyTreeView'
import { SuggestionsOverlay, changeKey } from '../components/SuggestionsOverlay'
import { TreeManager } from '../components/TreeManager'
import { isLivingMember, type Member, type PendingChange, type Relationship, type RelationKind } from '../types/family'

type RelationshipDraft = {
  id: string
  personId: string
  kind: RelationKind | ''
}

// The only relationship kinds the tree supports. A link is stored as an
// ID field on the people (spouseID, parent1ID, parent2ID) — Parent and
// Child are two views of the same parent link, Spouse is mutual.
const relationKinds: RelationKind[] = [
  'Parent', 'Child', 'Spouse',
]

const inverseKind: Record<RelationKind, RelationKind> = {
  Parent: 'Child',
  Child: 'Parent',
  Spouse: 'Spouse',
}

function makeId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function initials(member: Member) {
  return `${(member.firstName ?? '').charAt(0)}${(member.lastName ?? '').charAt(0)}`.toUpperCase()
}

function fullName(member: Member) {
  return `${member.firstName ?? ''} ${member.middleName ?? ''} ${member.lastName ?? ''}${member.suffix ? ` ${member.suffix}` : ''}`.replace(/\s+/g, ' ').trim()
}

function formatDate(value: string) {
  if (!value) return ''
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}
function getTodayDate() {
  const today = new Date()
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function InputUI() {
  // Members and relationships live in Ohana.xml on the backend. They are
  // loaded once on mount and re-fetched after every save; nothing is kept
  // in localStorage anymore.
  const [members, setMembers] = useState<Member[]>([])
  const [relationships, setRelationships] = useState<Relationship[]>([])
  const [formMode, setFormMode] = useState<'add' | 'connect'>('add')
  const [connectFromId, setConnectFromId] = useState('')
  const [connectToId, setConnectToId] = useState('')
  const [connectKind, setConnectKind] = useState<RelationKind | ''>('')
  const connectKindSelectRef = useRef<HTMLSelectElement | null>(null)
  const [treeId, setTreeId] = useState<string | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)

  const [firstName, setFirstName] = useState('')
  const [middleName, setMiddleName] = useState('')
  const [lastName, setLastName] = useState('')
  const [suffix, setSuffix] = useState<Member['suffix'] | ''>('')
  const [birthDate, setBirthDate] = useState('')
  const [isLiving, setIsLiving] = useState(true)
  const [deathDate, setDeathDate] = useState('')
  const [bio, setBio] = useState('')
  const [pronouns, setPronouns] = useState('')
  const [links, setLinks] = useState<RelationshipDraft[]>([
    { id: makeId(), personId: '', kind: '' },
  ])
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<'all' | 'living' | 'deceased'>('all')
  const [showAll, setShowAll] = useState(false)
  const [notice, setNotice] = useState('')
  // Errors render in a red banner with an X; successes in the green one
  // with a check. A raw backend error body is never shown as-is — api.ts
  // parses {"error": "..."} down to the plain message first.
  const [noticeIsError, setNoticeIsError] = useState(false)
  const [treeError, setTreeError] = useState('')
  // Bumped when the user signs in from the not-logged-in page, so the
  // mount effect re-runs and loads the tree.
  const [signedInNonce, setSignedInNonce] = useState(0)

  function showNotice(message: string) {
    setNoticeIsError(false)
    setNotice(message)
    window.setTimeout(() => setNotice(''), 4500)
  }

  function showError(message: string) {
    setNoticeIsError(true)
    setNotice(message)
  }
  // Owner review state: pending suggestions from the backend, whether the
  // signed-in caller owns this tree, and the ones parked for later. The
  // set-aside list lives only here (the schema has no place for it).
  const [pendingChanges, setPendingChanges] = useState<PendingChange[]>([])
  const [isOwner, setIsOwner] = useState(false)
  const [setAside, setSetAside] = useState<PendingChange[]>([])
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  // When a directory card's "Suggestion waiting" link is clicked, the
  // overlay opens on just that person's pending suggestions instead of
  // the set-aside list (null = set-aside list).
  const [pendingReviewChanges, setPendingReviewChanges] = useState<PendingChange[] | null>(null)
  // The person being edited in the add form (null = adding a new person).
  const [editingId, setEditingId] = useState<string | null>(null)
  // The tree manager (all the caller's trees) shows instead of the editor
  // when /input opens with no tree in the URL — opening it used to create
  // a brand-new empty tree every time.
  const [showManager, setShowManager] = useState(false)
  // The signed-in Google profile (name, picture, expiry) from the ID
  // token; null when signed out or the token is gone.
  const [profile, setProfile] = useState<GoogleProfile | null>(null)

  // Read the profile once on mount. An expired token is cleared on sight
  // (ID tokens live about an hour) so the UI offers sign-in again.
  useEffect(() => {
    const current = getProfile()
    if (current && isTokenExpired(current)) {
      clearIdToken()
      setProfile(null)
    } else {
      setProfile(current)
    }
  }, [])

  // Load one tree's data (members, relationships, ownership, pending
  // suggestions) — used by the mount effect and by the tree manager.
  async function loadTreeData(backendTreeId: string) {
    const data = await fetchFamilyDatabaseData(backendTreeId)
    setMembers(data.members)
    setRelationships(data.relationships)
    setIsOwner(data.isOwner === true)
    setPendingChanges(await fetchPendingChanges(backendTreeId))
  }

  // Open a tree from the manager: load it, record it in the URL, and
  // swap the manager for the editor.
  async function openTreeFromManager(backendTreeId: string) {
    const url = new URL(window.location.href)
    url.searchParams.set('treeId', backendTreeId)
    url.searchParams.delete('new')
    window.history.replaceState(null, '', url)
    setTreeId(backendTreeId)
    setShowManager(false)
    try {
      await loadTreeData(backendTreeId)
    } catch (error: unknown) {
      setTreeError(error instanceof Error ? error.message : 'Could not load the family tree.')
    }
  }

  useEffect(() => {
    let cancelled = false

    // The editor requires a sign-in. With nobody signed in there is no
    // tree to load and no tree to create — the not-logged-in page renders
    // instead (see the gate above the return).
    if (!getProfile()) {
      setShowManager(false)
      return () => {
        cancelled = true
      }
    }

    // The tree id lives in the URL (?treeId=...), so a refresh or a shared
    // link reopens the same tree instead of starting a new empty one.
    // ?new=1 (the landing page's "Create a New Tree") creates one. With
    // neither, show the tree manager instead of silently creating yet
    // another empty tree the owner could never find again.
    const params = new URLSearchParams(window.location.search)
    const existingId = params.get('treeId')
    const createNew = params.get('new') === '1'
    if (!existingId && !createNew) {
      setShowManager(true)
      return () => {
        cancelled = true
      }
    }
    const start =
      existingId && /^\d+$/.test(existingId)
        ? Promise.resolve({ id: Number(existingId) })
        : addTree().then((tree) => {
            const url = new URL(window.location.href)
            url.searchParams.set('treeId', String(tree.id))
            url.searchParams.delete('new')
            window.history.replaceState(null, '', url)
            return tree
          })

    start
      .then(async (tree) => {
        if (cancelled) return
        const backendTreeId = String(tree.id)
        setTreeId(backendTreeId)
        try {
          await loadTreeData(backendTreeId)
        } catch (error: unknown) {
          if (cancelled) return
          // The token died while the page was open: clear it and fall back
          // to the sign-in page instead of looping on the same 401.
          if (error instanceof Error && /401/.test(error.message)) {
            clearIdToken()
            setProfile(null)
            return
          }
          setTreeError(error instanceof Error ? error.message : 'Could not load the family tree.')
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof Error && /401/.test(error.message)) {
          clearIdToken()
          setProfile(null)
          return
        }
        setTreeError(error instanceof Error ? error.message : 'Could not create the family tree.')
      })

    return () => {
      cancelled = true
    }
  }, [signedInNonce])

  /** Re-reads the tree from the backend after a save, so the form, the
   * directory, and the tree view all show the same saved data. Pending
   * suggestions are re-read too — deciding one shifts every later index. */
  async function refreshFromBackend() {
    if (!treeId) return
    const data = await fetchFamilyDatabaseData(treeId)
    setMembers(data.members)
    setRelationships(data.relationships)
    setIsOwner(data.isOwner === true)
    setPendingChanges(await fetchPendingChanges(treeId))
    setRefreshToken((n) => n + 1)
  }

  // Set-asides that are still pending, matched by content (see
  // SuggestionsOverlay.changeKey) — ones already decided disappear.
  const visibleSetAside = setAside.filter((saved) =>
    pendingChanges.some((change) => changeKey(change) === changeKey(saved)),
  )

  // Owner's decision on a suggestion, from the tree menu or the overlay.
  async function handleReviewChange(change: PendingChange, decision: 'approve' | 'reject' | 'set-aside') {
    if (!treeId) return
    if (decision === 'set-aside') {
      setSetAside((current) =>
        current.some((saved) => changeKey(saved) === changeKey(change)) ? current : [...current, change],
      )
      setNotice('Suggestion set aside for later.')
      window.setTimeout(() => setNotice(''), 4500)
      return
    }
    try {
      if (decision === 'approve') await approveChange(treeId, change.id)
      else await rejectChange(treeId, change.id)
      setSetAside((current) => current.filter((saved) => changeKey(saved) !== changeKey(change)))
      setPendingReviewChanges((current) => current ? current.filter((saved) => changeKey(saved) !== changeKey(change)) : null)
      await refreshFromBackend()
      setNotice(decision === 'approve' ? 'Suggestion approved.' : 'Suggestion denied.')
      window.setTimeout(() => setNotice(''), 4500)
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not update the suggestion.')
    }
  }

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  )

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return members.filter((member) => {
      const matchesSearch = !query || `${member.firstName ?? ''} ${member.middleName ?? ''} ${member.lastName ?? ''} ${member.bio ?? ''}`.toLowerCase().includes(query)
      const matchesTab = activeTab === 'all' || (activeTab === 'living' ? isLivingMember(member) : !isLivingMember(member))
      return matchesSearch && matchesTab
    })
  }, [members, search, activeTab])

  const livingCount = members.filter((member) => isLivingMember(member)).length
  const deceasedCount = members.length - livingCount

  function updateLink(id: string, field: keyof Omit<RelationshipDraft, 'id'>, value: string) {
    setLinks((current) => current.map((link) => link.id === id ? ({ ...link, [field]: value } as RelationshipDraft) : link))
  }

  function addLinkRow() {
    setLinks((current) => [...current, { id: makeId(), personId: '', kind: '' }])
  }

  function removeLinkRow(id: string) {
    setLinks((current) => current.length === 1 ? current : current.filter((link) => link.id !== id))
  }

  function resetForm() {
    setEditingId(null)
    setFirstName('')
    setMiddleName('')
    setLastName('')
    setSuffix('')
    setBirthDate('')
    setIsLiving(true)
    setDeathDate('')
    setBio('')
    setPronouns('')
    setLinks([{ id: makeId(), personId: '', kind: '' }])
  }

  // The add ↔ link switch used to yank the page to the form every time,
  // which is what made moving between selecting a person and linking
  // people feel jarring. Only scroll when the form is actually off-screen;
  // when it is already in view, stay put and just focus the field.
  function scrollToFormIfNeeded() {
    const card = document.getElementById('member-form-card')
    if (!card) return false
    const rect = card.getBoundingClientRect()
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) return false
    card.scrollIntoView({ behavior: 'smooth' })
    return true
  }

  // Load a saved person into the add form for editing. Saving sends a
  // PATCH with empty strings for fields the user emptied (the backend
  // clears those); links are untouched unless new ones are added below.
  function startEdit(member: Member) {
    setEditingId(member.id)
    setFirstName(member.firstName ?? '')
    setMiddleName(member.middleName ?? '')
    setLastName(member.lastName ?? '')
    setSuffix(member.suffix ?? '')
    setBirthDate(member.birthDate ?? '')
    const living = isLivingMember(member)
    setIsLiving(living)
    setDeathDate(living ? '' : member.deathDate ?? '')
    setBio(member.bio ?? '')
    setPronouns(member.pronouns ?? '')
    setLinks([{ id: makeId(), personId: '', kind: '' }])
    setFormMode('add')
    scrollToFormIfNeeded()
  }

  // Triggered when dragging a connection between two nodes in FamilyTreeView
  function handleTreeConnect(connection: Connection) {
    setFormMode('connect')
    setConnectFromId(connection.source ?? '')
    setConnectToId(connection.target ?? '')
    setConnectKind('')

    const scrolled = scrollToFormIfNeeded()
    window.setTimeout(() => {
      connectKindSelectRef.current?.focus()
    }, scrolled ? 350 : 0)
  }

  // Right-clicking empty canvas in the tree: open a blank add form.
  function handlePaneAdd() {
    resetForm()
    setFormMode('add')
    scrollToFormIfNeeded()
  }

  // Admin node click in the tree: open the edit form for that person —
  // never the collaborator suggestion box. (Dragging a handle still
  // pre-fills a relation; see handleTreeConnect.)
  function handleAdminSelect(member: Member) {
    if (!isOwner) return
    startEdit(member)
  }

  async function handleConnectSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!treeId) {
      showError('The family tree is still initializing.')
      return
    }
    if (!connectFromId || !connectToId || !connectKind || connectFromId === connectToId) return

    const fromMember = memberById.get(connectFromId)
    const toMember = memberById.get(connectToId)
    if (!fromMember || !toMember) return

    const kind = connectKind as RelationKind
    const alreadyExists = relationships.some(
      (relationship) =>
        (relationship.fromId === connectFromId &&
          relationship.toId === connectToId &&
          relationship.kind === kind) ||
        (relationship.fromId === connectToId &&
          relationship.toId === connectFromId &&
          relationship.kind === inverseKind[kind])
    )

    if (alreadyExists) {
      showError('This relationship already exists.')
      return
    }

    // A collaborator never adds a relationship directly: the link goes to
    // the owner as a suggestion for review. Only the owner writes the link
    // onto the people (a parent link sets the child's parent1ID/parent2ID,
    // a spouse link sets both spouseIDs). The reciprocal view is derived,
    // not stored.
    try {
      if (isOwner) {
        await addRelationshipToTree(treeId, { fromId: connectFromId, toId: connectToId, kind })
        await refreshFromBackend()
        setNotice(`Connected ${fullName(fromMember)} and ${fullName(toMember)}.`)
      } else {
        await submitLinkSuggestion(treeId, connectFromId, connectToId, kind, members)
        setNotice(`Link suggestion submitted for admin review — ${fullName(fromMember)} and ${fullName(toMember)}.`)
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not save the connection.')
      return
    }
    setConnectKind('')
    setFormMode('add')
    window.setTimeout(() => setNotice(''), 4500)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!treeId) {
      showError('The family tree is still initializing.')
      return
    }
    const cleanFirst = firstName.trim()
    const cleanLast = lastName.trim()
    if (!cleanFirst || !cleanLast) return
    const today = getTodayDate()

    if (birthDate && birthDate > today) {
      showError('Date of birth cannot be in the future.')
      return
    }

    if (!isLiving && deathDate) {
      if (deathDate > today) {
        showError('Date of passing cannot be in the future.')
        return
      }

      if (birthDate && deathDate < birthDate) {
        showError('Date of passing cannot be before the date of birth.')
        return
      }
    }

    // The backend assigns the person's id (next positive integer) — the
    // client never invents one.
    const newMember: Partial<Member> = {
      firstName: cleanFirst,
      middleName: middleName.trim() || undefined,
      lastName: cleanLast,
      suffix: suffix || undefined,
      birthDate: birthDate || undefined,
      deathDate: isLiving ? undefined : deathDate || undefined,
      bio: bio.trim() || undefined,
      pronouns: pronouns.trim() || undefined,
    }

    try {
      // Editing an existing person: PATCH the saved record (empty strings
      // clear fields), then add any new links from the form. Adding a new
      // person: POST, then link the new id.
      let savedMemberId: string
      if (editingId) {
        await updatePersonInTree(treeId, editingId, {
          firstName: cleanFirst,
          middleName: middleName.trim(),
          lastName: cleanLast,
          suffix: suffix,
          birthDate: birthDate,
          deathDate: isLiving ? '' : deathDate,
          bio: bio.trim(),
          pronouns: pronouns.trim(),
        })
        savedMemberId = editingId
      } else {
        const savedMember = await addPersonToTree(treeId, newMember)
        savedMemberId = savedMember.id
      }
      for (const link of links) {
        if (!link.personId || !link.kind) continue
        const kind = link.kind as RelationKind
        await addRelationshipToTree(treeId, {
          fromId: savedMemberId, toId: link.personId, kind,
        })
      }
      await refreshFromBackend()
    } catch (error) {
      // Editing someone who was removed since the page loaded: say so in
      // plain words and re-read the tree, instead of showing the raw
      // backend error (`{"error":"Person not found"}`).
      if (editingId && error instanceof Error && /not found/i.test(error.message)) {
        showError(`${fullName(newMember as Member)} is no longer in this tree. The list has been refreshed.`)
        await refreshFromBackend()
        return
      }
      showError(error instanceof Error ? error.message : 'Could not save the family member.')
      return
    }
    resetForm()
    setNotice(editingId ? `${fullName(newMember as Member)} was updated.` : `${fullName(newMember as Member)} was added to your family.`)
    window.setTimeout(() => setNotice(''), 4500)
  }

  async function deleteMember(memberId: string) {
    const member = memberById.get(memberId)
    if (!member) return
    const confirmed = window.confirm(`Remove ${fullName(member)} and their relationship links?`)
    if (!confirmed) return
    if (!treeId) return
    try {
      await deletePersonFromTree(treeId, memberId)
      await refreshFromBackend()
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Could not remove the family member.')
    }
  }

  function relationshipsFor(memberId: string) {
    return relationships
      .filter((relationship) => relationship.fromId === memberId)
      .map((relationship) => ({ ...relationship, person: memberById.get(relationship.toId) }))
      .filter((relationship) => relationship.person)
  }

  const fromPerson = memberById.get(connectFromId)
  const toPerson = memberById.get(connectToId)

  // Admin pages require a sign-in: anyone else gets the sign-in page,
  // never the editor and never a prompt to create yet another tree.
  if (!profile) {
    return (
      <NotLoggedIn
        onSignedIn={() => {
          setProfile(getProfile())
          setSignedInNonce((n) => n + 1)
        }}
      />
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Ohana home">
          <img src={import.meta.env?.BASE_URL + "images/OhanaLogo.png"} alt="Ohana" />
        </a>
        <div className="topbar-right">
          {profile ? (
            <>
              {profile.picture ? (
                <img
                  src={profile.picture}
                  alt={profile.name ?? 'Your profile picture'}
                  title={profile.name ?? profile.email ?? 'Signed in'}
                  className="avatar"
                  style={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover' }}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="avatar avatar-user">{(profile.name ?? profile.email ?? 'Y').charAt(0).toUpperCase()}</div>
              )}
              {profile.name && <span style={{ fontSize: 13, fontWeight: 600 }}>{profile.name}</span>}
              <button
                type="button"
                onClick={() => {
                  signOut()
                  setProfile(null)
                  window.location.assign(import.meta.env?.BASE_URL || '/')
                }}
                style={{
                  padding: '7px 12px',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => window.location.assign(import.meta.env?.BASE_URL || '/')}
              style={{
                padding: '7px 12px',
                backgroundColor: '#0f766e',
                border: '1px solid #0f766e',
                borderRadius: 8,
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Sign in
            </button>
          )}
        </div>
      </header>

      <div className="page-layout" id="top">
        <aside className="sidebar">
          <div className="side-section-label">WORKSPACE</div>
          <button
            className={`side-link ${formMode === 'add' ? 'active' : ''}`}
            type="button"
            onClick={() => setFormMode('add')}
          >
            <Users size={17} /> Family members
          </button>
          <button
            className={`side-link ${formMode === 'connect' ? 'active' : ''}`}
            type="button"
            onClick={() => {
              if (members.length >= 2) setFormMode('connect')
              scrollToFormIfNeeded()
            }}
          >
            <GitBranch size={17} /> Relationships
          </button>
          <button className="side-link" type="button" onClick={() => document.getElementById('member-list')?.scrollIntoView({ behavior: 'smooth' })}>
            <BookOpen size={17} /> Member directory
          </button>
          <button className="side-link" type="button" onClick={() => setShowManager(true)}>
            <Share2 size={17} /> My trees
          </button>

          <div className="sidebar-divider" />
          <div className="side-section-label">YOUR FAMILY</div>
          <div className="family-mini-card">
            <div className="mini-icon"></div>
            <div>
              <strong>My family tree</strong>
              <span>{members.length} {members.length === 1 ? 'member' : 'members'} added</span>
            </div>
          </div>
        </aside>

        <main className="main-content">
          <div className="page-heading">
            <div>
              <h1>Build your family tree<span>.</span></h1>
            </div>
          </div>

          {treeError && <div className="error-banner" role="alert"><X size={17} /> {treeError}</div>}
          {notice && (noticeIsError ? (
            <div className="error-banner" role="alert"><X size={17} /> {notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>
          ) : (
            <div className="success-banner" role="status"><Check size={17} /> {notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>
          ))}
          {treeId && !isOwner && (
            <div role="note" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 8, backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontSize: 13 }}>
              This tree belongs to someone else — you can view it and suggest changes, but only its owner can edit it directly.
            </div>
          )}

          {showManager ? (
            <TreeManager onOpen={(id) => void openTreeFromManager(id)} />
          ) : (
          <>
          <div className="content-grid">
            <section className="form-card" id="member-form-card">
              <div className="card-heading">
                <div>
                  <h2>{formMode === 'connect' ? (isOwner ? 'Connect existing family members' : 'Suggest a relationship') : editingId ? 'Edit family member' : 'Add a family member'}</h2>
                </div>
                {members.length >= 2 && (
                  <div className="living-toggle" role="group" aria-label="Form mode">
                    <button
                      type="button"
                      className={formMode === 'add' ? 'selected' : ''}
                      onClick={() => setFormMode('add')}
                    >
                      New person
                    </button>
                    <button
                      type="button"
                      className={formMode === 'connect' ? 'selected' : ''}
                      onClick={() => setFormMode('connect')}
                    >
                      Link existing
                    </button>
                  </div>
                )}
              </div>

              {formMode === 'connect' ? (
                <form onSubmit={handleConnectSubmit}>
                  <div className="section-kicker"><span>SELECTED PEOPLE FROM TREE</span><i /></div>
                  <div className="form-grid relation-grid">
                    <label className="field">
                      <span>First person <b>*</b></span>
                      <div className="select-wrap">
                        <select
                          value={connectFromId}
                          onChange={(e) => setConnectFromId(e.target.value)}
                          required
                        >
                          <option value="">Select a person</option>
                          {members.map((member) => (
                            <option value={member.id} key={member.id}>{fullName(member)}</option>
                          ))}
                        </select>
                        <ChevronDown size={15} />
                      </div>
                    </label>

                    <label className="field">
                      <span>Relationship <b>*</b></span>
                      <div className="select-wrap">
                        <select
                          ref={connectKindSelectRef}
                          value={connectKind}
                          onChange={(e) => setConnectKind(e.target.value as RelationKind)}
                          required
                        >
                          <option value="">Select relationship</option>
                          {relationKinds.map((kind) => (
                            <option value={kind} key={kind}>{kind}</option>
                          ))}
                        </select>
                        <ChevronDown size={15} />
                      </div>
                    </label>

                    <label className="field">
                      <span>Second person <b>*</b></span>
                      <div className="select-wrap">
                        <select
                          value={connectToId}
                          onChange={(e) => setConnectToId(e.target.value)}
                          required
                        >
                          <option value="">Select a person</option>
                          {members
                            .filter((m) => m.id !== connectFromId)
                            .map((member) => (
                              <option value={member.id} key={member.id}>{fullName(member)}</option>
                            ))}
                        </select>
                        <ChevronDown size={15} />
                      </div>
                    </label>

                  </div>

                  {fromPerson && toPerson && connectKind && (
                    <div className="relationship-preview">
                      <Link2 size={14} /> {fullName(fromPerson)} is <b>{connectKind.toLowerCase()}</b> of {fullName(toPerson)}
                    </div>
                  )}

                  <div className="form-footer">
                    <span><b>*</b> Required fields</span>
                    <div className="footer-actions">
                      <button type="button" className="button-quiet" onClick={() => setFormMode('add')}>
                        Cancel
                      </button>
                      <button type="submit" className="button-primary">
                        {isOwner ? 'Save connection' : 'Submit link suggestion'} <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSubmit}>
                  <div className="section-kicker"><span>PERSONAL DETAILS</span><i /></div>
                  <div className="form-grid two-columns">
                    <label className="field">
                      <span>First name <b>*</b></span>
                      <input value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="Tom" required />
                    </label>
                    <label className="field">
                      <span>Middle name <small>Optional</small></span>
                      <input value={middleName} onChange={(event) => setMiddleName(event.target.value)} />
                    </label>
                    <label className="field">
                      <span>Last name <b>*</b></span>
                      <input value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="Cruise" required />
                    </label>
                      <label className="field">
                      <span>Suffix <small>Optional</small></span>
                       <select value={suffix} onChange={(event) => setSuffix(event.target.value as Member['suffix'] | '')}>
                       <option value="">None</option>
                       <option value="Jr.">Jr.</option>
                       <option value="Sr.">Sr.</option>
                       <option value="II">II</option>
                       <option value="III">III</option>
                       <option value="IV">IV</option>
                       <option value="V">V</option>
                       </select>
                      </label>
                    <label className="field">
                      <span>Pronouns <small>Optional</small></span>
                      <input value={pronouns} onChange={(event) => setPronouns(event.target.value)} placeholder="he/him" />
                    </label>
                    <label className="field">
                      <span>Date of birth</span>
                      <input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} />
                    </label>
                    <div className="field living-field">
                      <span>Living status</span>
                      <div className="living-toggle" role="group" aria-label="Living status">
                        <button className={isLiving ? 'selected' : ''} type="button" onClick={() => setIsLiving(true)}>Living</button>
                        <button className={!isLiving ? 'selected' : ''} type="button" onClick={() => setIsLiving(false)}>Passed away</button>
                      </div>
                    </div>
                    {!isLiving && (
                      <label className="field">
                        <span>Date of passing <small>Optional</small></span>
                        <input type="date" value={deathDate} onChange={(event) => setDeathDate(event.target.value)} />
                      </label>
                    )}
                  </div>

                  <div className="section-kicker relationship-kicker" id="relationship-section"><span>FAMILY CONNECTIONS</span><i /></div>
                  {members.length === 0 ? (
                    <div className="empty-connect"><UserRound size={18} /><span>Add your first person to start. </span></div>
                  ) : (
                    <div className="relationship-rows">
                      {links.map((link, index) => (
                        <div className="relationship-row" key={link.id}>
                          <div className="relationship-row-top"><span>CONNECTION {String(index + 1).padStart(2, '0')}</span>
                            {links.length > 1 && <button className="icon-button remove-link" type="button" onClick={() => removeLinkRow(link.id)} aria-label="Remove connection"><X size={15} /></button>}
                          </div>
                          <div className="form-grid relation-grid">
                            <label className="field">
                              <span>Person in your tree</span>
                              <div className="select-wrap"><select value={link.personId} onChange={(event) => updateLink(link.id, 'personId', event.target.value)}>
                                <option value="">Select a person</option>
                                {members.map((member) => <option value={member.id} key={member.id}>{fullName(member)}</option>)}
                              </select><ChevronDown size={15} /></div>
                            </label>
                            <label className="field">
                              <span>New person&apos;s relationship</span>
                              <div className="select-wrap"><select value={link.kind} onChange={(event) => updateLink(link.id, 'kind', event.target.value)}>
                                <option value="">Select relationship</option>
                                {relationKinds.map((kind) => <option value={kind} key={kind}>{kind}</option>)}
                              </select><ChevronDown size={15} /></div>
                            </label>
                          </div>
                          {link.kind && link.personId && (
                            <div className="relationship-preview"><Link2 size={14} /> {firstName.trim() || 'This person'} is <b>{link.kind.toLowerCase()}</b> of {memberById.get(link.personId) ? fullName(memberById.get(link.personId)!) : 'the selected person'}</div>
                          )}
                        </div>
                      ))}
                      <button type="button" className="add-connection" onClick={addLinkRow}><Plus size={15} /> Add another connection</button>
                    </div>
                  )}

                  <div className="section-kicker notes-kicker"><span>NOTES</span><i /></div>
                  <label className="field notes-field">
                    <span><small>Optional</small></span>
                    <textarea value={bio} onChange={(event) => setBio(event.target.value)} placeholder="A memoir" rows={3} />
                  </label>

                  <div className="form-footer">
                    <span><b>*</b> Required fields</span>
                    <div className="footer-actions">
                      <button type="button" className="button-quiet" onClick={resetForm}>{editingId ? 'Cancel edit' : 'Clear form'}</button>
                      <button type="submit" className="button-primary">{editingId ? 'Save changes' : 'Add family member'} <ArrowRight size={16} /></button>
                    </div>
                  </div>
                </form>
              )}
            </section>
            <aside className="right-column">
              <section className="stats-card">
                <div className="stats-head"><div><span className="small-label">YOUR FAMILY TREE</span></div><div className="stats-ornament"></div></div>
                <div className="stats-total"><strong>{members.length.toString().padStart(2, '0')}</strong><span>family members</span></div>
                <div className="stats-bar"><span style={{ width: `${members.length ? (livingCount / members.length) * 100 : 0}%` }} /></div>
                <div className="stats-legend"><span> Living <b>{livingCount}</b></span><span> Deceased <b>{deceasedCount}</b></span></div>
              </section>
            </aside>
          </div>

          <section className="directory-section" id="member-list">
            <div className="directory-heading">
              <div><div className="eyebrow"></div><h2>Family directory</h2></div>
              <div className="footer-actions">
                <div className="directory-count">{members.length} {members.length === 1 ? 'person' : 'people'}</div>
              </div>
            </div>
            <div className="directory-toolbar">
              <div className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search family members" /></div>
              <div className="filter-tabs" role="tablist" aria-label="Filter members">
                <button type="button" className={activeTab === 'all' ? 'active' : ''} onClick={() => setActiveTab('all')}>All <span>{members.length}</span></button>
                <button type="button" className={activeTab === 'living' ? 'active' : ''} onClick={() => setActiveTab('living')}>Living <span>{livingCount}</span></button>
                <button type="button" className={activeTab === 'deceased' ? 'active' : ''} onClick={() => setActiveTab('deceased')}>Deceased <span>{deceasedCount}</span></button>
              </div>
            </div>

            {members.length > 0 && (
              filteredMembers.length === 0 ? (
                <div className="no-results">No family members match that search.</div>
              ) : (
                <div className="member-list">
                  {(showAll ? filteredMembers : filteredMembers.slice(0, 5)).map((member, index) => {
                    const connections = relationshipsFor(member.id)
                    const waiting = pendingChanges.filter((change) => change.personId === member.id)
                    return (
                      <article className="member-card" key={member.id} onClick={() => startEdit(member)} style={{ cursor: 'pointer' }}>
                        <div className={`member-avatar avatar-${index % 5}`}>{initials(member)}</div>
                        <div className="member-main"><div className="member-name-line"><h3>{fullName(member)}</h3>{!isLivingMember(member) && <span className="remembered-tag">Deceased</span>}</div>
                          <div className="member-meta">{member.birthDate && <span>{formatDate(member.birthDate)}{!isLivingMember(member) && member.deathDate ? ` – ${formatDate(member.deathDate)}` : ''}</span>}{!member.birthDate && <span>Family member</span>}</div>
                          {connections.length > 0 && <div className="connection-chips">{connections.slice(0, 3).map((connection) => <span key={connection.id}><Link2 size={11} /> {connection.kind} of {fullName(connection.person!)}</span>)}{connections.length > 3 && <span>+{connections.length - 3} more</span>}</div>}
                          {member.bio && <p className="member-note">{member.bio}</p>}
                          {waiting.length > 0 && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation()
                                setPendingReviewChanges(waiting)
                                setSuggestionsOpen(true)
                              }}
                              style={{
                                marginTop: 6,
                                padding: 0,
                                background: 'none',
                                border: 'none',
                                fontSize: 12.5,
                                fontWeight: 700,
                                color: '#15803d',
                                cursor: 'pointer',
                                textDecoration: 'underline',
                              }}
                            >
                              {waiting.length} suggestion{waiting.length === 1 ? '' : 's'} waiting — review
                            </button>
                          )}
                        </div>
                        <button className="icon-button delete-member" type="button" onClick={(event) => { event.stopPropagation(); startEdit(member) }} title={`Edit ${fullName(member)}`} aria-label={`Edit ${fullName(member)}`}><Pencil size={16} /></button>
                        <button className="icon-button delete-member" type="button" onClick={(event) => { event.stopPropagation(); deleteMember(member.id) }} title={`Remove ${fullName(member)}`} aria-label={`Remove ${fullName(member)}`}><Trash2 size={16} /></button>
                      </article>
                    )
                  })}
                  {filteredMembers.length > 5 && <button className="show-more" type="button" onClick={() => setShowAll((value) => !value)}>{showAll ? 'Show fewer' : `Show all ${filteredMembers.length} members`} <ChevronDown size={15} className={showAll ? 'rotate-up' : ''} /></button>}
                </div>
              )
            )}
          </section>
          <section className="tree-section">
            <h2>Family Tree</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
              Drag from one persons handle to another to define a relationship between them.
            </p>
            {visibleSetAside.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  onClick={() => setSuggestionsOpen(true)}
                  style={{
                    padding: '9px 18px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #16a34a',
                    borderRadius: 8,
                    color: '#15803d',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Suggestions set aside ({visibleSetAside.length})
                </button>
              </div>
            )}
             <FamilyTreeView
               treeId={treeId ?? undefined}
               refreshToken={refreshToken}
               onConnectMembers={handleTreeConnect}
               onSelectMember={handleAdminSelect}
               onEditMember={startEdit}
               onPaneAdd={handlePaneAdd}
               isOwner={isOwner}
               pendingChanges={pendingChanges}
               onReviewChange={handleReviewChange}
              />
          </section>
          </>
          )}
        </main>
      </div>
      {suggestionsOpen && (
        <SuggestionsOverlay
          changes={pendingReviewChanges ?? visibleSetAside}
          title={pendingReviewChanges ? 'Suggestions waiting' : undefined}
          members={members}
          onDecide={handleReviewChange}
          onRemove={(change) => setSetAside((current) => current.filter((saved) => changeKey(saved) !== changeKey(change)))}
          onClose={() => { setSuggestionsOpen(false); setPendingReviewChanges(null) }}
        />
      )}
    </div>
  )
}

export default InputUI
