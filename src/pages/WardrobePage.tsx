import { useState, useMemo, useRef, useEffect } from 'react'
import { Plus, Search, Shirt, Compass, X, ChevronDown, ChevronLeft } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { clsx } from 'clsx'

import { ClothingCard } from '@/components/wardrobe/ClothingCard'
import { useItemImage } from '@/hooks/useItemImage'
import { AddItemModal } from '@/components/wardrobe/AddItemModal'
import { WardrobeScanner, type PhotoPiece } from '@/components/wardrobe/WardrobeScanner'
import { ItemDetailModal } from '@/components/wardrobe/ItemDetailModal'
import { MyOutfits } from '@/components/saved/MyOutfits'
import { BuildBoard } from '@/components/build/BuildBoard'
import { ShareSheet } from '@/components/friends/ShareSheet'
import type { ShareTarget } from '@/lib/friendService'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useWardrobeStore } from '@/store/wardrobeStore'
import { useKlosetStore } from '@/store/klosetStore'
import { useUserStore } from '@/store/userStore'
import { deleteImage } from '@/lib/imageStorage'
import { deleteWithUndo, notify } from '@/store/undoStore'
import { useSampleKloset } from '@/hooks/useSampleKloset'
import { useRetagPieces } from '@/hooks/useRetagPieces'
import { ReviewPieces } from '@/components/wardrobe/ReviewPieces'
import { RecolourPieces } from '@/components/wardrobe/RecolourPieces'
import { loadRecolourReviewed, recolourCandidate, type RecolourCandidate } from '@/lib/recolour'
import { useAuth } from '@/contexts/AuthContext'
import { insertItem, updateItem as dbUpdateItem, deleteItem as dbDeleteItem } from '@/lib/wardrobeService'
import type { ClothingItem, ClothingCategory } from '@/types'
import { CategoryGlyph } from '@/components/wardrobe/categoryVisuals'

type KlosetView = 'pieces' | 'build' | 'outfits'

export function WardrobePage() {
  const navigate = useNavigate()
  const profile = useUserStore((s) => s.profile)
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const viewParam = searchParams.get('view')
  const view: KlosetView = viewParam === 'outfits' || viewParam === 'build' ? viewParam : 'pieces'
  const setView = (next: KlosetView) => {
    setSearchParams(next === 'pieces' ? {} : { view: next }, { replace: true })
    console.log('[wardrobe] view changed', next)
  }
  const { items, setItems, addItem, updateItem, removeItem, activeCategory, setActiveCategory } =
    useWardrobeStore()
  const { collections, activeCollectionId, createCollection, selectCollection, addItems, removeItem: removeCollectionItem, setCollectionItems } = useKlosetStore()
  const [creatingKloset, setCreatingKloset] = useState(false)
  const [newKlosetName, setNewKlosetName] = useState('')
  const [showKlosetMenu, setShowKlosetMenu] = useState(false)
  const [completeSelectionMode, setCompleteSelectionMode] = useState(false)
  const [showMainPicker, setShowMainPicker] = useState(false)
  const [mainPickerIds, setMainPickerIds] = useState<string[]>([])
  const klosetMenuRef = useRef<HTMLDivElement>(null)
  const addMenuRef = useRef<HTMLDivElement>(null)

  const [showAddModal, setShowAddModal] = useState(false)
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  // Pieces cut out of an uploaded photo, shown together to review and save.
  const [photoPieces, setPhotoPieces] = useState<PhotoPiece[] | null>(null)
  const [addPhotoTab, setAddPhotoTab] = useState<'upload' | 'browse'>('upload')
  const [selectedUploadFiles, setSelectedUploadFiles] = useState<File[] | null>(null)
  const [editItem, setEditItem] = useState<ClothingItem | undefined>()
  const [detailItem, setDetailItem] = useState<ClothingItem | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  // My Kloset opens on the folder overview; tapping a folder shows its pieces.
  const [showFolders, setShowFolders] = useState(true)
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null)
  const activeCollection = collections.find((collection) => collection.id === activeCollectionId) ?? collections[0]
  const isMainCollection = activeCollectionId === 'main'
  const closetItems = useMemo(
    () => isMainCollection ? items : items.filter((item) => activeCollection?.itemIds.includes(item.id)),
    [items, isMainCollection, activeCollection],
  )

  useEffect(() => {
    if (!showKlosetMenu) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !klosetMenuRef.current?.contains(event.target)) setShowKlosetMenu(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [showKlosetMenu])

  useEffect(() => {
    if (!showAddMenu) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !addMenuRef.current?.contains(event.target)) setShowAddMenu(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowAddMenu(false) }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [showAddMenu])

  useEffect(() => {
    if (!completeSelectionMode) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setCompleteSelectionMode(false)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [completeSelectionMode])

  const favouriteCount = closetItems.filter((item) => item.isFavourite).length
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of closetItems) {
      counts[item.category] = (counts[item.category] ?? 0) + 1
    }
    return counts
  }, [closetItems])

  const filteredItems = useMemo(() => {
    // Search spans the entire Kloset even when a category folder was open.
    let result = searchQuery.trim() || activeCategory === 'all'
      ? closetItems
      : closetItems.filter((i) => i.category === activeCategory)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.colour.some((c) => c.toLowerCase().includes(q)) ||
          i.material?.toLowerCase().includes(q) ||
          i.brand?.toLowerCase().includes(q)
      )
    }
    return result
  }, [closetItems, activeCategory, searchQuery])

  const sampleKloset = useSampleKloset()
  const retag = useRetagPieces()
  const handleAddSamples = async () => {
    const added = await sampleKloset.load()
    if (!isMainCollection) addItems(activeCollectionId, added.map((item) => item.id))
  }

  const handleSaveItem = (item: ClothingItem) => {
    if (editItem) {
      updateItem(item.id, item)
      if (user) dbUpdateItem(user.id, item).catch(() => {})
    } else {
      addItem(item)
      if (!isMainCollection) addItems(activeCollectionId, [item.id])
      if (user) insertItem(user.id, item).catch(() => {})
    }
    setEditItem(undefined)
  }

  const handleEdit = (item: ClothingItem) => {
    setDetailItem(null)
    setEditItem(item)
    setShowAddModal(true)
  }

  // Hidden straight away; the database row and photo only go once the Undo toast closes.
  const handleDelete = (id: string) => {
    if (!isMainCollection) {
      const collectionName = activeCollection?.name ?? 'this Kloset'
      deleteWithUndo({
        message: `Removed ${items.find((item) => item.id === id)?.name ?? 'piece'} from ${collectionName}`,
        keys: [`kloset:${activeCollectionId}:${id}`],
        remove: () => {
          removeCollectionItem(activeCollectionId, id)
          setDetailItem(null)
        },
        restore: () => addItems(activeCollectionId, [id]),
      })
      return
    }
    const index = items.findIndex((i) => i.id === id)
    const item = items[index]
    if (!item) return
    const putBack = () => {
      const current = useWardrobeStore.getState().items.filter((i) => i.id !== id)
      setItems([...current.slice(0, index), item, ...current.slice(index)])
    }
    deleteWithUndo({
      message: `Removed ${item.name}`,
      keys: [`wardrobe:${id}`],
      remove: () => {
        removeItem(id)
        setDetailItem(null)
      },
      restore: putBack,
      commit: async () => {
        if (user) {
          try {
            await dbDeleteItem(user.id, id, item.imageStoragePath)
          } catch (err) {
            putBack()
            notify(`Couldn't remove ${item.name}. It's back in your Kloset.`)
            throw err
          }
        }
        if (item.imageId) deleteImage(item.imageId).catch(() => {})
      },
    })
  }

  const handleIncrementWorn = (item: ClothingItem) => {
    const updated = { ...item, timesWorn: item.timesWorn + 1 }
    updateItem(item.id, { timesWorn: updated.timesWorn })
    if (user) dbUpdateItem(user.id, updated).catch(() => {})
    setDetailItem((prev) => prev ? { ...prev, timesWorn: updated.timesWorn } : null)
  }

  const handleToggleFavourite = (item: ClothingItem) => {
    const updated = { ...item, isFavourite: !item.isFavourite, updatedAt: new Date().toISOString() }
    updateItem(item.id, { isFavourite: updated.isFavourite, updatedAt: updated.updatedAt })
    if (user) dbUpdateItem(user.id, updated).catch(() => {})
    setDetailItem((prev) => prev?.id === item.id ? { ...prev, isFavourite: updated.isFavourite } : prev)
  }

  const openAdd = () => {
    setEditItem(undefined)
    setSelectedUploadFiles(null)
    setAddPhotoTab('upload')
    setShowAddModal(true)
  }

  const openAddBrowse = () => {
    setEditItem(undefined)
    setSelectedUploadFiles(null)
    setAddPhotoTab('browse')
    setShowAddModal(true)
  }

  const uploadInputRef = useRef<HTMLInputElement>(null)

  const openCompletePiece = (item: ClothingItem) => {
    setCompleteSelectionMode(false)
    navigate('/stylist', { state: { mode: 'item', itemId: item.id } })
  }

  const openMainPicker = () => {
    setMainPickerIds(activeCollection?.itemIds ?? [])
    setShowMainPicker(true)
  }
  const saveMainPicker = () => {
    setCollectionItems(activeCollectionId, mainPickerIds)
    setShowMainPicker(false)
  }

  const name = profile?.name?.split(' ')[0] ?? 'Your'
  const mainKlosetName = profile?.name ? `${name}'s Kloset` : 'My Kloset'
  useEffect(() => {
    if (activeCategory !== 'all' && !categoryCounts[activeCategory]) setActiveCategory('all')
  }, [activeCategory, categoryCounts, setActiveCategory])
  const handleSelectKloset = (id: string) => {
    selectCollection(id)
    setCreatingKloset(false)
    setShowKlosetMenu(false)
  }
  const handleCreateKloset = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createCollection(newKlosetName)) {
      setNewKlosetName('')
      setCreatingKloset(false)
      setShowKlosetMenu(false)
    }
  }
  return (
    <div className="min-h-screen bg-warm-cream pt-16 lg:pt-20 pb-28 md:pb-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">

        {/* Header */}
        {view === 'build' ? (
          <div className="pt-5 pb-5 sm:pt-8">
            <BuildBoard
              onSaved={() => setView('outfits')}
              onBack={() => setView('outfits')}
              onAddPiece={openAdd}
              availableItems={closetItems}
            />
          </div>
        ) : <>
        <div className="flex min-h-14 items-center justify-between gap-3 pb-4 pt-2">
          <div className="flex min-w-0 items-center gap-2">
          <div ref={klosetMenuRef} className="relative min-w-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={showKlosetMenu}
              onClick={() => setShowKlosetMenu((visible) => !visible)}
              className="flex max-w-full items-center gap-2 text-left font-display text-2xl sm:text-3xl font-medium leading-tight text-text-primary"
            >
              <span className="truncate">{activeCollectionId === 'main' ? mainKlosetName : (collections.find((collection) => collection.id === activeCollectionId)?.name ?? mainKlosetName)}</span>
              <ChevronDown size={17} className="shrink-0" aria-hidden="true" />
            </button>
            {view === 'pieces' && closetItems.length > 0 && <p className="mt-0.5 text-xs text-text-muted tabular-nums">{closetItems.length} {closetItems.length === 1 ? 'piece' : 'pieces'}{favouriteCount > 0 ? ` · ${favouriteCount} ${favouriteCount === 1 ? 'favourite' : 'favourites'}` : ''}</p>}
            {showKlosetMenu && <div role="menu" className="absolute left-0 top-full z-40 mt-3 w-64 max-w-[calc(100vw-2rem)] border border-text-primary/10 bg-surface p-2 shadow-lifted">
              {collections.map((collection) => {
                const label = collection.id === 'main' ? mainKlosetName : collection.name
                return <button key={collection.id} role="menuitem" onClick={() => handleSelectKloset(collection.id)} className={clsx('flex w-full items-center px-3 py-2.5 text-left text-sm transition-colors hover:bg-text-primary/5', activeCollectionId === collection.id ? 'font-medium text-text-primary' : 'text-text-muted')}>{label}</button>
              })}
              <div className="my-1 border-t border-text-primary/10" />
              {creatingKloset ? <form onSubmit={handleCreateKloset} className="flex flex-col gap-2 p-2">
                <input autoFocus required maxLength={40} value={newKlosetName} onChange={(event) => setNewKlosetName(event.target.value)} placeholder="e.g. Bali Kloset" aria-label="New Kloset name" className="min-w-0 border-b border-text-primary/25 bg-transparent px-1 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none" />
                <div className="flex items-center justify-between">
                  <button type="button" onClick={() => { setCreatingKloset(false); setNewKlosetName('') }} className="px-2 py-1 text-xs text-text-muted hover:text-text-primary">Cancel</button>
                  <button type="submit" className="px-2 py-1 text-xs font-medium text-text-primary hover:underline">Create Kloset</button>
                </div>
              </form> : <button role="menuitem" onClick={() => setCreatingKloset(true)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-text-primary hover:bg-text-primary/5"><Plus size={15} /> New Kloset</button>}
            </div>}
          </div>
          </div>

          {view === 'pieces' && <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button onClick={() => setShowSearch((visible) => !visible)} aria-pressed={showSearch} aria-label="Search wardrobe" className="flex h-10 w-10 items-center justify-center text-text-primary transition-colors hover:bg-text-primary/5">
              {showSearch ? <X size={18} strokeWidth={1.4} /> : <Search size={18} strokeWidth={1.4} />}
            </button>
            <div ref={addMenuRef} className="relative">
              <button type="button" aria-haspopup="menu" aria-expanded={showAddMenu} onClick={() => setShowAddMenu((visible) => !visible)} className="inline-flex h-10 items-center gap-2 bg-text-primary px-4 text-xs font-medium uppercase tracking-widest text-warm-cream transition-colors hover:bg-text-primary/85 active:scale-[0.98]">
                <Plus size={14} strokeWidth={1.5} /> Add <ChevronDown size={13} className={clsx('transition-transform', showAddMenu && 'rotate-180')} aria-hidden="true" />
              </button>
              {showAddMenu && <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-48 border border-text-primary/10 bg-surface p-1 shadow-lifted">
                <button role="menuitem" onClick={() => { setShowAddMenu(false); setShowScanner(true) }} className="block w-full px-3 py-2.5 text-left text-sm font-medium text-text-primary hover:bg-text-primary/5">Scan wardrobe</button>
                <button role="menuitem" onClick={() => { setShowAddMenu(false); uploadInputRef.current?.click() }} className="block w-full px-3 py-2.5 text-left text-sm text-text-primary hover:bg-text-primary/5">Upload</button>
                <button role="menuitem" onClick={() => { setShowAddMenu(false); openAddBrowse() }} className="block w-full px-3 py-2.5 text-left text-sm text-text-primary hover:bg-text-primary/5">Browse</button>
                <div className="my-1 border-t border-text-primary/10" />
                <button role="menuitem" onClick={() => { setShowAddMenu(false); setView('build') }} className="block w-full px-3 py-2.5 text-left text-sm text-text-primary hover:bg-text-primary/5">Create outfit</button>
              </div>}
            </div>
          </div>}
        </div>

        {view === 'pieces' && showSearch && <div className="mb-4 animate-fade-up">
          <div className="relative">
            <Search size={16} strokeWidth={1.25} className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-text-muted" />
            <input autoFocus type="search" placeholder="Search by name, colour, material…" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="w-full border-b border-text-primary/25 bg-transparent py-2.5 pl-7 pr-8 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-text-primary focus:outline-none" />
            {searchQuery && <button onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary"><X size={16} strokeWidth={1.25} /></button>}
          </div>
        </div>}

        {/* Two primary views; Build stays available from outfit creation. */}
        <div role="tablist" aria-label="My Kloset sections" className="mb-4 flex gap-6 border-b border-text-primary/10 sm:gap-8">
          {([['pieces', 'Pieces'], ['outfits', 'Outfits']] as const).map(([value, label]) => (
            <button
              key={value}
              role="tab"
              aria-selected={view === value}
              onClick={() => setView(value)}
              className={clsx(
                'relative -mb-px pt-3 pb-3 text-xs uppercase tracking-widest transition-colors',
                view === value
                  ? 'text-text-primary font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-text-primary'
                  : 'text-text-muted hover:text-text-primary'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {view === 'outfits' ? <MyOutfits /> : <>

        <RetagBanner retag={retag} />
        <RecolourBanner />

        {!isMainCollection && <div className="mb-3 flex justify-end">
          <button onClick={openMainPicker} className="inline-flex items-center gap-2 border border-text-primary/25 px-3 py-2 text-2xs font-medium uppercase tracking-widest text-text-primary transition-colors hover:border-text-primary/50">
            <Plus size={14} /> Add from {mainKlosetName}
          </button>
        </div>}

        {/* Inside a folder: a way back to the folder overview */}
        {closetItems.length > 0 && !showFolders && !searchQuery.trim() && !completeSelectionMode && (
          <div className="mb-5 flex items-center gap-2">
            <button type="button" onClick={() => setShowFolders(true)} className="-ml-2 inline-flex h-10 items-center gap-1 px-2 text-sm text-text-muted transition-colors hover:text-text-primary">
              <ChevronLeft size={17} strokeWidth={1.5} /> Folders
            </button>
            <span className="text-text-primary/20" aria-hidden="true">/</span>
            <h2 className="text-sm font-medium text-text-primary">{FOLDER_LABEL[activeCategory]}</h2>
            <span className="text-sm text-text-muted tabular-nums">{filteredItems.length}</span>
          </div>
        )}

        {/* Content */}
        {closetItems.length === 0 ? isMainCollection ? (
          <EmptyState onAdd={openAdd} onLoadSamples={() => void handleAddSamples()} onStyleMe={() => navigate('/stylist?mode=outfit')} />
        ) : (
          <EmptySubsetState closetName={activeCollection?.name ?? 'this Kloset'} mainKlosetName={mainKlosetName} onAddFromMain={openMainPicker} onAddPiece={openAdd} />
        ) :
        filteredItems.length === 0 ? (
          <NoResultsState query={searchQuery.trim()} category={searchQuery.trim() ? 'all' : activeCategory} onClear={() => {
            setSearchQuery('')
            setActiveCategory('all')
            setShowFolders(true)
          }} />
        ) : showFolders && !searchQuery.trim() && !completeSelectionMode ? (
          <FolderGrid
            items={closetItems}
            categoryCounts={categoryCounts}
            onOpen={(category) => { setActiveCategory(category); setShowFolders(false) }}
          />
        ) : (
          <>
            {completeSelectionMode && <div className="mb-4 flex min-h-10 items-center justify-between border-y border-text-primary/15 py-2 text-sm text-text-primary" role="status">
              <span>Pick a piece to complete</span>
              <button type="button" onClick={() => setCompleteSelectionMode(false)} className="text-xs text-text-muted underline underline-offset-4 transition-colors hover:text-text-primary">Cancel</button>
            </div>}
            {closetItems.length < 3 && <div className="mb-4 flex items-center justify-between gap-3 border-y border-text-primary/10 py-3 text-sm text-text-muted">
              <span>Add a few more pieces for more complete outfit ideas.</span>
              <button onClick={() => navigate('/stylist?mode=outfit')} className="shrink-0 border border-text-primary/25 px-3 py-2 text-2xs font-medium uppercase tracking-widest text-text-primary hover:border-text-primary/50">Style me</button>
            </div>}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 sm:gap-x-5 gap-y-10">
              {filteredItems.map((item) => (
                <ClothingCard
                  key={item.id}
                  item={item}
                  selectionMode={completeSelectionMode}
                  onClick={() => completeSelectionMode ? openCompletePiece(item) : setDetailItem(item)}
                  onDelete={(e) => { e.stopPropagation(); handleDelete(item.id) }}
                  deleteLabel={isMainCollection ? `Delete ${item.name}` : `Remove ${item.name} from ${activeCollection?.name ?? 'this Kloset'}`}
                  onCompletePiece={(e) => { e.stopPropagation(); openCompletePiece(item) }}
                  isFavourite={item.isFavourite}
                  onFavourite={() => handleToggleFavourite(item)}
                />
              ))}
              {!completeSelectionMode && <AddItemCard onClick={openAdd} />}
            </div>
          </>
        )}
        </>}
        </>}
      </div>

      <WardrobeScanner
        open={showScanner || !!photoPieces}
        photoPieces={photoPieces}
        onClose={() => { setShowScanner(false); setPhotoPieces(null) }}
        onSaveItems={(scanned) => {
          // Same as saving one new piece, for each scanned piece.
          scanned.forEach((item) => {
            addItem(item)
            if (!isMainCollection) addItems(activeCollectionId, [item.id])
            if (user) insertItem(user.id, item).catch(() => {})
          })
          notify(`Added ${scanned.length} ${scanned.length === 1 ? 'piece' : 'pieces'} to your Kloset`)
        }}
      />
      <AddItemModal
        open={showAddModal}
        onClose={() => { setShowAddModal(false); setEditItem(undefined); setSelectedUploadFiles(null) }}
        onSave={handleSaveItem}
        editItem={editItem}
        initialTab={addPhotoTab}
        initialFiles={selectedUploadFiles}
        onSplitPieces={(pieces) => {
          // Several pieces in the photo: review them all together, sorted by type.
          setShowAddModal(false)
          setSelectedUploadFiles(null)
          setPhotoPieces(pieces)
        }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-label="Choose clothing photos from your photo library"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (!files.length) return
          setSelectedUploadFiles(files)
          setAddPhotoTab('upload')
          setEditItem(undefined)
          setShowAddModal(true)
        }}
      />

      <ItemDetailModal
        item={detailItem}
        open={!!detailItem}
        onClose={() => setDetailItem(null)}
        onEdit={() => detailItem && handleEdit(detailItem)}
        onStyle={() => detailItem && openCompletePiece(detailItem)}
        onDelete={() => detailItem && handleDelete(detailItem.id)}
        onIncrementWorn={() => detailItem && handleIncrementWorn(detailItem)}
        onSend={() => detailItem && setShareTarget({ kind: 'item', item: detailItem })}
        deleteLabel={isMainCollection ? 'Remove from Kloset' : `Remove from ${activeCollection?.name ?? 'this Kloset'}`}
      />

      <MainClosetPicker
        open={showMainPicker}
        items={items}
        selectedIds={mainPickerIds}
        onToggle={(id) => setMainPickerIds((selected) => selected.includes(id) ? selected.filter((itemId) => itemId !== id) : [...selected, id])}
        onClose={() => setShowMainPicker(false)}
        onSave={saveMainPicker}
        mainKlosetName={mainKlosetName}
      />

      <ShareSheet target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  )
}

function EmptyState({ onAdd, onLoadSamples, onStyleMe }: { onAdd: () => void; onLoadSamples: () => void; onStyleMe: () => void }) {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col items-center justify-center text-center py-20 px-4">
      <Shirt size={40} strokeWidth={1} className="mb-5 text-text-primary/40" />
      <h2 className="font-display text-3xl font-medium text-text-primary mb-2">Your Kloset is empty</h2>
      <p className="mb-8 max-w-sm text-sm leading-relaxed text-text-muted">Add a photo of something you own and Kloset sorts it into folders for you.</p>
      <div className="flex flex-col items-center gap-4">
        <Button size="lg" onClick={onAdd} className="gap-2">
          <Plus size={16} />
          Add your first item
        </Button>
        <Button variant="outline" size="md" onClick={onStyleMe}>Style me</Button>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-text-muted">
          <button onClick={() => navigate('/discover')} className="inline-flex items-center gap-1.5 hover:text-text-primary"><Compass size={14} /> Browse inspiration</button>
          <button onClick={onLoadSamples} className="hover:text-text-primary">Load a sample Kloset</button>
        </div>
      </div>
    </div>
  )
}

function EmptySubsetState({ closetName, mainKlosetName, onAddFromMain, onAddPiece }: { closetName: string; mainKlosetName: string; onAddFromMain: () => void; onAddPiece: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
      <Shirt size={36} strokeWidth={1} className="mb-5 text-text-primary/40" />
      <h2 className="mb-2 font-display text-2xl font-medium text-text-primary">{closetName} is empty</h2>
      <p className="mb-6 max-w-md text-sm leading-relaxed text-text-muted">
        Choose pieces from {mainKlosetName} to include here. New pieces you add here will also be saved in {mainKlosetName}.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button onClick={onAddFromMain} className="border border-text-primary/25 px-4 py-3 text-2xs font-medium uppercase tracking-widest text-text-primary transition-colors hover:border-text-primary/50">
          Add from {mainKlosetName}
        </button>
        <button onClick={onAddPiece} className="px-4 py-3 text-2xs font-medium uppercase tracking-widest text-text-muted transition-colors hover:text-text-primary">
          Add a new piece
        </button>
      </div>
    </div>
  )
}

function MainClosetPicker({ open, items, selectedIds, onToggle, onClose, onSave, mainKlosetName }: {
  open: boolean
  items: ClothingItem[]
  selectedIds: string[]
  onToggle: (id: string) => void
  onClose: () => void
  onSave: () => void
  mainKlosetName: string
}) {
  const [query, setQuery] = useState('')
  const visibleItems = items.filter((item) => {
    const search = query.trim().toLowerCase()
    return !search || item.name.toLowerCase().includes(search) || item.category.toLowerCase().includes(search) || item.colour.some((colour) => colour.toLowerCase().includes(search))
  })

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Add pieces from ${mainKlosetName}`}
      maxWidth="max-w-xl"
      footer={(
        <div className="flex items-center justify-between gap-4">
          <span className="text-xs text-text-muted">{selectedIds.length} selected</span>
          <Button variant="outline" size="sm" onClick={onSave}>Save selection</Button>
        </div>
      )}
    >
      <div className="px-6 py-5">
        <p className="mb-4 text-sm leading-relaxed text-text-muted">Select which main-closet pieces should appear in this Kloset. Changes here won’t remove pieces from your main Kloset.</p>
        <div className="relative mb-3">
          <Search size={15} strokeWidth={1.25} className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-text-muted" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your main Kloset" aria-label="Search main Kloset pieces" className="w-full border-b border-text-primary/20 bg-transparent py-2 pl-6 text-sm text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none" />
        </div>
        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-text-muted">Your main Kloset has no pieces yet. Add pieces there first.</p>
        ) : visibleItems.length === 0 ? (
          <p className="py-8 text-center text-sm text-text-muted">No pieces match that search.</p>
        ) : (
          <div className="max-h-[52dvh] divide-y divide-text-primary/10 overflow-y-auto">
            {visibleItems.map((item) => (
              <MainClosetPickerRow key={item.id} item={item} selected={selectedIds.includes(item.id)} onToggle={() => onToggle(item.id)} />
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

function MainClosetPickerRow({ item, selected, onToggle }: { item: ClothingItem; selected: boolean; onToggle: () => void }) {
  const imageUrl = useItemImage(item)
  return (
    <label className="flex cursor-pointer items-center gap-3 py-3">
      <input type="checkbox" checked={selected} onChange={onToggle} className="h-4 w-4 shrink-0 accent-butter-yellow" />
      <span className="flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden bg-tile">
        {imageUrl ? <img src={imageUrl} alt="" className="h-full w-full object-cover" /> : <Shirt size={20} strokeWidth={1} className="text-text-muted/60" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-text-primary">{item.name}</span>
      </span>
    </label>
  )
}

function NoResultsState({ query, category, onClear }: { query: string; category: string; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4">
      <Search size={28} strokeWidth={1} className="mb-4 text-text-primary/40" />
      <h3 className="font-display text-2xl font-medium text-text-primary mb-2">Nothing found</h3>
      <p className="text-text-muted text-sm mb-6">
        {query
          ? `Nothing in your Kloset matches “${query}”. Try a colour, material or brand.`
          : `You don't have any ${FOLDER_LABEL[category]?.toLowerCase() ?? 'pieces'} yet.`}
      </p>
      <button
        onClick={onClear}
        className="text-sm text-text-primary underline underline-offset-4 hover:text-text-muted transition-colors"
      >
        {query ? 'Clear search' : 'Show all pieces'}
      </button>
    </div>
  )
}

// ─── Folders ────────────────────────────────────────────────────────────────

const FOLDER_ORDER: (ClothingCategory | 'all')[] = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories', 'all']
const FOLDER_LABEL: Record<string, string> = {
  all: 'All pieces', tops: 'Tops', bottoms: 'Bottoms', dresses: 'Dresses',
  outerwear: 'Woolens', shoes: 'Shoes', accessories: 'Accessories',
}

// New on every page load (website or app), so each visit shows different covers,
// but stable while the page stays open so covers don't reshuffle on every render.
const COVER_SEED = Math.floor(Math.random() * 2 ** 31)

function coverScore(id: string): number {
  let h = COVER_SEED
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761)
  return (h ^ (h >>> 16)) >>> 0
}

/** Three pieces for a folder's cover, preferring ones with photos. */
function pickCover(items: ClothingItem[]): ClothingItem[] {
  const hasPhoto = (i: ClothingItem) => !!(i.imageUrl || i.imageId || i.imageStoragePath)
  return [...items]
    .sort((a, b) => Number(hasPhoto(b)) - Number(hasPhoto(a)) || coverScore(a.id) - coverScore(b.id))
    .slice(0, 3)
}

function FolderGrid({ items, categoryCounts, onOpen }: {
  items: ClothingItem[]
  categoryCounts: Record<string, number>
  onOpen: (category: ClothingCategory | 'all') => void
}) {
  const folders = FOLDER_ORDER.filter((category) => category === 'all' || (categoryCounts[category] ?? 0) > 0)
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
      {folders.map((category) => {
        const inFolder = category === 'all' ? items : items.filter((item) => item.category === category)
        return <FolderCard key={category} category={category} items={inFolder} onClick={() => onOpen(category)} />
      })}
    </div>
  )
}

function FolderCard({ category, items, onClick }: { category: ClothingCategory | 'all'; items: ClothingItem[]; onClick: () => void }) {
  const cover = useMemo(() => pickCover(items), [items])
  const label = FOLDER_LABEL[category]
  return (
    <button type="button" onClick={onClick} aria-label={`${label}, ${items.length} ${items.length === 1 ? 'piece' : 'pieces'}`} className="group w-full text-left">
      {/* One tall lead piece and two beside it: portrait tiles fit clothing photos without empty bands. */}
      <div className="grid aspect-[4/3] w-full grid-cols-[3fr_2fr] grid-rows-2 gap-px overflow-hidden bg-text-primary/10 transition-shadow duration-500 group-hover:shadow-soft">
        {[0, 1, 2].map((slot) => (
          <FolderCoverTile key={cover[slot]?.id ?? `empty-${slot}`} item={cover[slot]} lead={slot === 0} category={category === 'all' ? cover[slot]?.category ?? 'tops' : category} />
        ))}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <span className="font-display text-xl font-medium leading-tight text-text-primary underline-offset-4 decoration-text-primary/30 group-hover:underline">{label}</span>
        <span className="text-xs text-text-muted tabular-nums">{items.length} {items.length === 1 ? 'piece' : 'pieces'}</span>
      </div>
    </button>
  )
}

function FolderCoverTile({ item, category, lead }: { item?: ClothingItem; category: string; lead: boolean }) {
  const url = useItemImage(item)
  // Own photos are cutouts, so show them whole; store photos have their own backdrop, so fill the tile.
  const cutout = item?.imageSource === 'local'
  return (
    <div className={clsx('flex min-h-0 items-center justify-center overflow-hidden bg-tile', lead && 'row-span-2')}>
      {url
        ? <img src={url} alt="" loading="lazy" className={clsx('h-full w-full transition-transform duration-700 ease-editorial group-hover:scale-[1.015] mix-blend-multiply dark:mix-blend-normal', cutout ? 'object-contain p-[8%]' : 'object-cover')} />
        : <CategoryGlyph category={category} size={lead ? 48 : 32} className={item ? 'text-text-muted' : 'text-text-primary/15'} />}
    </div>
  )
}

function AddItemCard({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="group w-full self-start text-left">
      <div className="w-full aspect-[3/4] ring-1 ring-inset ring-text-primary/15 group-hover:ring-text-primary/40 flex flex-col items-center justify-center gap-3 transition-colors">
        <span className="w-12 h-12 rounded-full ring-1 ring-text-primary/20 group-hover:bg-text-primary group-hover:text-warm-cream group-hover:ring-text-primary flex items-center justify-center text-text-primary transition-colors duration-300">
          <Plus size={18} strokeWidth={1.25} />
        </span>
        <span className="text-2xs uppercase tracking-widest text-text-muted group-hover:text-text-primary transition-colors">
          Add a piece
        </span>
      </div>
    </button>
  )
}

// Pieces whose colour tag may be a near colour from before Kloset knew true
// brights (see src/lib/recolour.ts): one list to check, offered once per piece.
function RecolourBanner() {
  const items = useWardrobeStore((state) => state.items)
  const [reviewed, setReviewed] = useState(loadRecolourReviewed)
  const [checking, setChecking] = useState<RecolourCandidate[] | null>(null)
  const candidates = useMemo(() => items
    .filter((item) => !reviewed.has(item.id))
    .map(recolourCandidate)
    .filter((candidate): candidate is RecolourCandidate => candidate !== null), [items, reviewed])
  if (!candidates.length && !checking) return null
  return (
    <>
      {candidates.length > 0 && !checking && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-text-primary/10 bg-surface px-4 py-3">
          <p className="text-sm text-text-muted">
            Kloset knows more colours now. Check {candidates.length} {candidates.length === 1 ? 'piece' : 'pieces'} so outfits avoid colour clashes.
          </p>
          <button type="button" onClick={() => setChecking(candidates)} className="rounded-full bg-text-primary px-4 py-2 text-xs font-medium uppercase tracking-widest text-warm-cream hover:bg-text-primary/90">
            Check colours
          </button>
        </div>
      )}
      {checking && <RecolourPieces candidates={checking} onClose={() => { setChecking(null); setReviewed(loadRecolourReviewed()) }} />}
    </>
  )
}

// Pieces saved without details (tagging was down when they were added):
// outfits can't tell what they are, so offer a quick one-by-one review.
function RetagBanner({ retag }: { retag: ReturnType<typeof useRetagPieces> }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [reviewing, setReviewing] = useState<ClothingItem[] | null>(null)
  const count = retag.untagged.length
  // From Home's "Review pieces" note: open the review straight away.
  useEffect(() => {
    if (searchParams.get('review') !== '1') return
    if (retag.untagged.length) setReviewing(retag.untagged)
    searchParams.delete('review')
    setSearchParams(searchParams, { replace: true })
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps
  if (count === 0 && !reviewing) return null
  return (
    <>
      {count > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-text-primary/10 bg-surface px-4 py-3">
          <p className="text-sm text-text-muted">
            Review {count} {count === 1 ? 'piece' : 'pieces'} for better recommendations. Tags are suggested; just check them.
          </p>
          <button type="button" onClick={() => setReviewing(retag.untagged)} className="rounded-full bg-text-primary px-4 py-2 text-xs font-medium uppercase tracking-widest text-warm-cream hover:bg-text-primary/90">
            Review
          </button>
        </div>
      )}
      {reviewing && <ReviewPieces pieces={reviewing} onClose={() => setReviewing(null)} />}
    </>
  )
}
