import { Background, BackgroundVariant, BaseEdge, ConnectionMode, Controls, EdgeLabelRenderer, Handle, MiniMap, NodeResizer, Position, ReactFlow, SelectionMode, getSmoothStepPath, useEdgesState, useNodesState, type Connection, type Edge, type EdgeProps, type Node, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import { BatteryCharging, Box, Cable, Camera, Cloud, Copy, Database, Edit3, Eye, Group, Maximize2, Minimize2, Monitor, Network, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Phone, Plus, Printer, Radio, Router, Save, Search, Server, Shield, Trash2, Type, X, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useNetHelper } from '../store'
import type { CableType, DeviceType, HandleLayout, HandleSide, NetworkSwitch, TopologyLink, TopologyNode } from '../types'
import { Modal } from '../components/Layout'
import { useSaveState } from '../components/saveState'
import { useNodePing, pingTitle, type NodePingState } from '../usePing'
import { usePreferences } from '../usePreferences'
import { SafeAction } from '../components/SafeAction'
import { WebInterfaceLink } from '../components/WebInterfaceLink'
import { normalizeWebUrl, resolveWebUrl } from '../webUrl'
import { useLocalPreference } from '../useLocalPreference'
import { topologyLayers, topologyNodeZIndex, topologyEdgeZIndex } from '../topologyLayers'

interface DeviceNodeData extends Record<string, unknown> { label: string; name?: string; ip?: string; text?: string; type: DeviceType; color: string; manufacturerId?: string; handles: HandleLayout; switchId?: string; highlighted?: boolean; width?: number; height?: number; fontSize?: number; groupLabelPosition?: 'top' | 'center'; ping?: NodePingState; resizeGroup?: (width: number, height: number) => void }
type DeviceFlowNode = Node<DeviceNodeData, 'device' | 'group' | 'text'>
interface LinkEdgeData extends Record<string, unknown> { sourcePort: string; targetPort: string; cableType: CableType; label?: string; showLabel?: boolean }
type LinkFlowEdge = Edge<LinkEdgeData, 'networkLink'>

type LinkForm = Omit<TopologyLink, 'id'> & { id?: string }
type DeletionSnapshot = { topologyId: string; nodes: TopologyNode[]; links: TopologyLink[]; message: string; positions?: { id: string; before: { x: number; y: number }; after: { x: number; y: number } }[] }
const defaultHandles: HandleLayout = { top: 1, bottom: 1, left: 1, right: 1 }
const emptyNodeList: TopologyNode[] = []

/** Sorts IPv4 numerically, puts other addresses next and empty IPs last. */
function ipSortKey(ip: string) {
  const value = ip.trim()
  if (!value) return '\uffff'
  const octets = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (octets) return octets.slice(1).map((part) => Number(part).toString().padStart(3, '0')).join('.')
  return `\ufffe${value}`
}

/** Auto-link: keep the current device while its IP still matches, otherwise return a unique IP match. */
function linkedDeviceForIp(switches: NetworkSwitch[], ip: string, currentId?: string) {
  const value = ip.trim()
  if (!value) return undefined
  const matches = switches.filter((device) => device.ip.trim() === value)
  const current = currentId ? matches.find((device) => device.id === currentId) : undefined
  return current ?? (matches.length === 1 ? matches[0] : undefined)
}
const emptyLink: LinkForm = { source: '', target: '', sourcePort: '', targetPort: '', cableType: 'copper', label: '' }
const cableLabels: Record<CableType, string> = { copper: 'Медь', fiber: 'Оптоволокно', dac: 'DAC', wireless: 'Беспроводная' }
const cableColors: Record<CableType, string> = { copper: '#facc15', fiber: '#2196f3', dac: '#111111', wireless: '#ef4444' }
const deviceLabels: Record<DeviceType, string> = { switch: 'Коммутатор', router: 'Маршрутизатор', pc: 'Компьютер', server: 'Сервер', firewall: 'Межсетевой экран', 'access-point': 'Точка доступа', printer: 'Принтер', phone: 'IP-телефон', camera: 'Камера', cloud: 'Облако / Интернет', ups: 'ИБП', nas: 'Сетевое хранилище', 'patch-panel': 'Патч-панель', text: 'Текст', group: 'Группа / шкаф' }
const deviceIcons: Record<DeviceType, LucideIcon> = { switch: Network, router: Router, pc: Monitor, server: Server, firewall: Shield, 'access-point': Radio, printer: Printer, phone: Phone, camera: Camera, cloud: Cloud, ups: BatteryCharging, nas: Database, 'patch-panel': PanelsTopLeft, text: Type, group: Group }
const sidePositions: Record<HandleSide, Position> = { top: Position.Top, bottom: Position.Bottom, left: Position.Left, right: Position.Right }

function NodeHandles({ layout }: { layout: HandleLayout }) {
  return <>{(Object.entries(layout) as [HandleSide, number][]).flatMap(([side, count]) => Array.from({ length: count }, (_, index) => {
    const offset = `${((index + 1) / (count + 1)) * 100}%`
    const style = side === 'top' || side === 'bottom' ? { left: offset } : { top: offset }
    return <Handle key={`${side}-${index}`} id={`${side}-${index + 1}`} type="source" position={sidePositions[side]} style={style} />
  }))}</>
}

function portLabelPosition(x: number, y: number, position: Position, distance: number) {
  if (position === Position.Left) return { x: x - distance, y }
  if (position === Position.Right) return { x: x + distance, y }
  if (position === Position.Top) return { x, y: y - distance }
  return { x, y: y + distance }
}

function NetworkLinkEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, style, data, selected }: EdgeProps) {
  const linkData = data as LinkEdgeData | undefined
  const labelZIndex = selected ? topologyLayers.selectedLabel : topologyLayers.label
  const { preferences } = usePreferences()
  const showPorts = preferences.topologyShowPorts
  const [path] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12, offset: 24 })
  const sourceLabel = portLabelPosition(sourceX, sourceY, sourcePosition, 30)
  const targetLabel = portLabelPosition(targetX, targetY, targetPosition, 30)
  const width = selected ? preferences.topologyLinkWidth + 2 : preferences.topologyLinkWidth
  return <>
    <BaseEdge id={`${id}-bridge`} path={path} style={{ stroke: 'var(--flow-bg)', strokeWidth: width + 6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ ...style, strokeWidth: width, strokeDasharray: linkData?.cableType === 'wireless' ? '8 7' : undefined, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
    <EdgeLabelRenderer>
       {showPorts && <span className={`edge-port-label ${selected ? 'selected' : ''}`} style={{ zIndex: labelZIndex, transform: `translate(-50%, -50%) translate(${sourceLabel.x}px,${sourceLabel.y}px)` }}>{linkData?.sourcePort || '?'}</span>}
       {showPorts && <span className={`edge-port-label ${selected ? 'selected' : ''}`} style={{ zIndex: labelZIndex, transform: `translate(-50%, -50%) translate(${targetLabel.x}px,${targetLabel.y}px)` }}>{linkData?.targetPort || '?'}</span>}
       {linkData?.showLabel !== false && linkData?.label && <span className={`edge-detail-label ${selected ? 'selected' : ''}`} style={{ zIndex: labelZIndex, transform: `translate(-50%, -50%) translate(${((sourceX + targetX) / 2)}px,${((sourceY + targetY) / 2)}px)` }}>{linkData?.label}</span>}
    </EdgeLabelRenderer>
  </>
}

function NodeTypeIcon({ type, size = 20 }: { type: DeviceType; size?: number }) {
  const Icon = deviceIcons[type]
  return <Icon size={size} />
}

function DeviceNode({ data, selected }: NodeProps<DeviceFlowNode>) {
  return <div className={`flow-device ${selected ? 'selected' : ''} ${data.highlighted ? 'highlighted' : ''}`} style={{ '--node-color': data.color } as React.CSSProperties}>
    {selected && <span className="selection-mark">✓</span>}
    {data.ping && <span className={`ping-dot ping-${data.ping.status}`} role="img" aria-label={pingTitle(data.ping)} title={pingTitle(data.ping)} />}
    <NodeHandles layout={data.handles} />
    <span className="flow-icon"><NodeTypeIcon type={data.type} /></span><div className="flow-device-text"><strong>{data.name || data.label}</strong>{data.ip && <small>{data.ip}</small>}</div>
  </div>
}
function GroupNode({ data, selected }: NodeProps<DeviceFlowNode>) {
  return <div className={`flow-group label-${data.groupLabelPosition ?? 'top'} ${selected ? 'selected' : ''}`} style={{ '--node-color': data.color } as React.CSSProperties}><NodeResizer isVisible={selected} minWidth={240} minHeight={160} maxWidth={1200} maxHeight={900} lineClassName="group-resize-line" handleClassName="group-resize-handle" onResizeEnd={(_, params) => data.resizeGroup?.(Math.round(params.width), Math.round(params.height))} />{selected && <span className="selection-mark">✓</span>}<div className="flow-group-title"><Group size={17} /><strong>{data.label}</strong></div></div>
}
function TextNode({ data, selected }: NodeProps<DeviceFlowNode>) {
  return <div className={`flow-text-node ${selected ? 'selected' : ''}`} style={{ color: data.color, fontSize: `${data.fontSize ?? 18}px` }}>{data.label}</div>
}
const nodeTypes = { device: DeviceNode, group: GroupNode, text: TextNode }
const edgeTypes = { networkLink: NetworkLinkEdge }

export function TopologyPage() {
  const { id } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { topologies, switches, manufacturers, settings, addTopology, updateTopology, deleteTopology } = useNetHelper()
  const { preferences: personalPreferences } = usePreferences()
  // Фон полотна: React Flow не имеет режима «без фона», поэтому вариант 'none' просто не рендерит Background.
  const flowBackground = { variant: (personalPreferences.topologyFlowBackground === 'none' ? 'dots' : personalPreferences.topologyFlowBackground) as BackgroundVariant, hidden: personalPreferences.topologyFlowBackground === 'none' }
  const saveState = useSaveState()
  const [listCollapsed, setListCollapsed] = useLocalPreference('nethelper-topology-list-collapsed', false)
  const [expanded, setExpanded] = useState(false)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const expandButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!expanded) return
    const inerted: { element: HTMLElement; wasInert: boolean }[] = []
    let branch: HTMLElement | null = workspaceRef.current
    while (branch?.parentElement && branch.parentElement !== document.body) {
      const parent: HTMLElement = branch.parentElement
      for (const sibling of parent.children) {
        if (sibling !== branch && sibling instanceof HTMLElement) {
          inerted.push({ element: sibling, wasInert: sibling.inert })
          sibling.inert = true
        }
      }
      branch = parent
    }
    const expandButton = expandButtonRef.current
    expandButton?.focus({ preventScroll: true })
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"]')) return
      if (event.key === 'Escape') { event.preventDefault(); setExpanded(false); return }
      if (event.key !== 'Tab') return
      const elements = [...(workspaceRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, textarea, [tabindex="0"]') ?? [])].filter((element) => element.getClientRects().length > 0)
      const first = elements[0]
      const last = elements.at(-1)
      if (first && !workspaceRef.current?.contains(document.activeElement)) { event.preventDefault(); first.focus() }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      inerted.forEach(({ element, wasInert }) => { element.inert = wasInert })
      window.removeEventListener('keydown', onKeyDown)
      if (expandButton?.isConnected) expandButton.focus({ preventScroll: true })
    }
  }, [expanded])
  const active = topologies.find((item) => item.id === id) ?? topologies[0]
  const { states: pingStates, checking: pingChecking, refresh: refreshPing } = useNodePing(active?.nodes ?? emptyNodeList, settings.pingEnabled)
  const highlightedNode = searchParams.get('node')
  const highlightedDevice = searchParams.get('device')
  const highlightedPort = searchParams.get('port')
  const [editMode, setEditMode] = useState(false)
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null)
  const [nodeDraft, setNodeDraft] = useState<TopologyNode | null>(null)
  const [nodeIsNew, setNodeIsNew] = useState(false)
  const nodeOriginal = useRef<TopologyNode | null>(null)
  const nodeEditorTopology = useRef('')
  const [nodeError, setNodeError] = useState('')
  const beginNodeEdit = (node: TopologyNode, isNew = false) => {
    if (!editMode || !active) return
    nodeOriginal.current = isNew ? null : structuredClone(node)
    setNodeIsNew(isNew)
    nodeEditorTopology.current = active.id
    setNodeDraft(structuredClone(node)); setEditingNodeId(node.id); setNodeError(''); setDeviceFilter('')
  }
  const closeNodeEditor = () => { setEditingNodeId(null); setNodeDraft(null); setNodeError('') }
  const saveNodeDraft = (event: FormEvent) => {
    event.preventDefault()
    if (!nodeDraft) return
    let normalizedUrl: string
    try { normalizedUrl = normalizeWebUrl(nodeDraft.webUrl ?? '') } catch (reason) { setNodeError(reason instanceof Error ? reason.message : 'Некорректный адрес веб-интерфейса.'); return }
    const savedDraft = { ...nodeDraft, webUrl: normalizedUrl || undefined }
    const topology = useNetHelper.getState().topologies.find((item) => item.id === nodeEditorTopology.current)
    if (!topology) { setNodeError('Схема удалена в другой вкладке. Изменения не сохранены.'); return }
    const original = nodeOriginal.current
    if (!original) updateTopology(topology.id, { nodes: [...topology.nodes, savedDraft] })
    else {
      const latest = topology.nodes.find((node) => node.id === original.id)
      if (!latest) { setNodeError('Узел удалён в другой вкладке.'); return }
      const patch: Partial<TopologyNode> = {}
      for (const key of Object.keys(savedDraft) as (keyof TopologyNode)[]) {
        if (JSON.stringify(savedDraft[key]) === JSON.stringify(original[key])) continue
        if (JSON.stringify(latest[key]) !== JSON.stringify(original[key])) { setNodeError('Эти поля уже изменены в другой вкладке. Закройте форму и откройте её снова.'); return }
        Object.assign(patch, { [key]: savedDraft[key] })
      }
      updateTopology(topology.id, { nodes: topology.nodes.map((node) => node.id === latest.id ? { ...node, ...patch } : node) })
    }
    closeNodeEditor()
  }
  const updateNodeDraft = (_id: string, patch: { nodes: TopologyNode[] }) => setNodeDraft(patch.nodes.find((node) => node.id === editingNodeId) ?? null)
  const draftNodes = nodeDraft ? [...(active?.nodes ?? []).filter((node) => node.id !== nodeDraft.id), nodeDraft] : active?.nodes ?? []
  const [viewingNodeId, setViewingNodeId] = useState<string | null>(null)
  const [linkForm, setLinkForm] = useState<LinkForm | null>(null)
  const [copiedNodes, setCopiedNodes] = useState<TopologyNode[]>([])
  const [undoHistory, setUndoHistory] = useState<DeletionSnapshot[]>([])
  const [undoNoticeVisible, setUndoNoticeVisible] = useState(false)
  const [topologyQuery, setTopologyQuery] = useState('')
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<DeviceFlowNode, LinkFlowEdge> | null>(null)
  const centeredDeviceRef = useRef<string | null>(null)
  const fittedTopologyRef = useRef<string | null>(null)
  const [nodes, setNodes, onNodesChange] = useNodesState<DeviceFlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<LinkFlowEdge>([])
  const layeredNodes = useMemo(() => nodes.map((node) => ({ ...node, zIndex: topologyNodeZIndex(node.type, node.selected) })), [nodes])
  const layeredEdges = useMemo(() => edges.map((edge) => ({ ...edge, zIndex: topologyEdgeZIndex(edge.selected) })), [edges])
  const [deviceFilter, setDeviceFilter] = useState('')
  const linkedSwitchId = nodeDraft?.switchId
  const deviceOptions = useMemo(() => {
    const sorted = [...switches].sort((left, right) => ipSortKey(left.ip).localeCompare(ipSortKey(right.ip)) || left.hostname.localeCompare(right.hostname))
    const query = deviceFilter.trim().toLowerCase()
    const filtered = query ? sorted.filter((device) => device.ip.toLowerCase().includes(query)) : sorted
    if (linkedSwitchId) {
      const linked = sorted.find((device) => device.id === linkedSwitchId)
      if (linked && !filtered.some((device) => device.id === linked.id)) return [linked, ...filtered]
    }
    return filtered
  }, [switches, deviceFilter, linkedSwitchId])

  useEffect(() => { if (active && id !== active.id) navigate(`/topology/${active.id}`, { replace: true }) }, [active, id, navigate])
  useEffect(() => {
    setNodes((current) => (active?.nodes ?? []).map((node) => {
      const previous = current.find((item) => item.id === node.id)
      return {
        id: node.id,
         type: node.type === 'group' ? 'group' : node.type === 'text' ? 'text' : 'device',
        position: { x: node.x, y: node.y },
        selected: previous?.selected,
        style: node.type === 'group' ? { width: node.width ?? 420, height: node.height ?? 260 } : undefined,
        data: {
           label: node.label,
           text: node.text,
           name: node.name,
          ip: node.ip,
          type: node.type,
           color: node.color,
          manufacturerId: node.manufacturerId,
          handles: node.handles ?? defaultHandles,
           width: node.width,
           height: node.height,
           fontSize: node.fontSize,
           groupLabelPosition: node.groupLabelPosition,
          switchId: node.switchId,
          highlighted: node.id === highlightedNode || node.switchId === highlightedDevice || node.ip === highlightedDevice || node.label === highlightedDevice,
          resizeGroup: node.type === 'group' && active ? (width: number, height: number) => updateTopology(active.id, { nodes: active.nodes.map((item) => item.id === node.id ? { ...item, width, height } : item) }) : undefined,
        },
      } as DeviceFlowNode
    }))
  }, [active, highlightedDevice, highlightedNode, manufacturers, setNodes, updateTopology])
  useEffect(() => {
    setNodes((current) => current.map((node) => node.data.ping === pingStates[node.id] ? node : { ...node, data: { ...node.data, ping: pingStates[node.id] } }))
  }, [pingStates, setNodes])
  useEffect(() => {
    setEdges((current) => (active?.links ?? []).map((link) => {
      const previous = current.find((edge) => edge.id === link.id)
      return { id: link.id, source: link.source, target: link.target, sourceHandle: link.sourceHandle, targetHandle: link.targetHandle, type: 'networkLink', selected: previous?.selected, data: { sourcePort: link.sourcePort, targetPort: link.targetPort, cableType: link.cableType, label: link.label, showLabel: link.showLabel }, style: { strokeWidth: highlightedPort && (link.sourcePort === highlightedPort || link.targetPort === highlightedPort) ? 4 : 2, stroke: cableColors[link.cableType] } }
    }))
  }, [active?.links, highlightedPort, setEdges])

  useEffect(() => {
    if (!highlightedDevice && !highlightedNode) centeredDeviceRef.current = null
  }, [highlightedDevice, highlightedNode])

  const filteredTopologies = useMemo(() => {
    const query = topologyQuery.trim().toLowerCase()
    if (!query) return topologies
    return topologies.filter((topology) => [topology.name, topology.description, ...topology.nodes.map((node) => node.label), ...topology.nodes.map((node) => node.ip)].some((value) => value?.toLowerCase().includes(query)))
  }, [topologies, topologyQuery])

  useEffect(() => {
    const traceKey = `${active?.id}:${highlightedNode ?? highlightedDevice}`
    if (!flowInstance || (!highlightedDevice && !highlightedNode) || centeredDeviceRef.current === traceKey) return
    const target = nodes.find((node) => highlightedNode ? node.id === highlightedNode : node.data.switchId === highlightedDevice || node.data.ip === highlightedDevice || node.data.label === highlightedDevice)
    if (!target) return
    centeredDeviceRef.current = traceKey
    fittedTopologyRef.current = active?.id ?? null
    const timer = window.setTimeout(() => {
      const currentTarget = flowInstance.getNode(target.id)
      if (!currentTarget) return
      const width = currentTarget.measured?.width ?? 166
      const height = currentTarget.measured?.height ?? 61
      void flowInstance.setCenter(currentTarget.position.x + width / 2, currentTarget.position.y + height / 2, { zoom: 1.35, duration: 800 })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [active?.id, flowInstance, highlightedDevice, highlightedNode, nodes])

  const activeNodeSignature = useMemo(() => (active?.nodes ?? []).map((node) => node.id).sort().join('|'), [active?.nodes])
  const canvasNodeSignature = useMemo(() => nodes.map((node) => node.id).sort().join('|'), [nodes])

  useEffect(() => {
    if (!flowInstance || !active || highlightedDevice || highlightedNode || fittedTopologyRef.current === active.id) return
    if (activeNodeSignature !== canvasNodeSignature) return
    fittedTopologyRef.current = active.id
    const timer = window.setTimeout(() => {
      if (!active.nodes.length) {
        void flowInstance.setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 300 })
        return
      }
      void flowInstance.fitView({ padding: .18, duration: 500, minZoom: .1, maxZoom: 1.5 })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [active, activeNodeSignature, canvasNodeSignature, flowInstance, highlightedDevice, highlightedNode])

  const pushDeletion = useCallback((snapshot: DeletionSnapshot) => {
    setUndoHistory((history) => [...history, snapshot].slice(-20))
    setUndoNoticeVisible(true)
  }, [setUndoHistory, setUndoNoticeVisible])
  const onNodeDragStop = useCallback((_: MouseEvent | TouchEvent, draggedNode: DeviceFlowNode) => {
    if (!active || !editMode) return
    const flowNodes = flowInstance?.getNodes() ?? nodes
    const positions = new Map(flowNodes.map((node) => [node.id, node.id === draggedNode.id ? draggedNode.position : node.position]))
    const moved = active.nodes.flatMap((node) => {
      const after = positions.get(node.id)
      return after && (after.x !== node.x || after.y !== node.y) ? [{ id: node.id, before: { x: node.x, y: node.y }, after }] : []
    })
    if (moved.length) pushDeletion({ topologyId: active.id, nodes: [], links: [], positions: moved, message: `Перемещено узлов: ${moved.length}` })
    updateTopology(active.id, { nodes: active.nodes.map((item) => {
      const position = positions.get(item.id)
      return position ? { ...item, x: position.x, y: position.y } : item
    }) })
  }, [active, editMode, flowInstance, nodes, updateTopology, pushDeletion])
  const onNodesDelete = useCallback((deleted: DeviceFlowNode[]) => {
    if (!active || !editMode) return
    const ids = new Set(deleted.map((node) => node.id))
    const deletedNodes = active.nodes.filter((node) => ids.has(node.id))
    const deletedLinks = active.links.filter((link) => ids.has(link.source) || ids.has(link.target))
    pushDeletion({ topologyId: active.id, nodes: deletedNodes, links: deletedLinks, message: `Удалено узлов: ${deletedNodes.length}` })
    updateTopology(active.id, { nodes: active.nodes.filter((node) => !ids.has(node.id)), links: active.links.filter((link) => !ids.has(link.source) && !ids.has(link.target)) })
  }, [active, editMode, updateTopology, pushDeletion])
  const onEdgesDelete = useCallback((deleted: LinkFlowEdge[]) => {
    if (!active || !editMode) return
    const ids = new Set(deleted.map((edge) => edge.id))
    const deletedLinks = active.links.filter((link) => ids.has(link.id))
    setUndoHistory((current) => {
      const last = current[current.length - 1]
      if (last?.topologyId !== active.id) return [...current, { topologyId: active.id, nodes: [], links: deletedLinks, message: `Удалено связей: ${deletedLinks.length}` }].slice(-20)
      const savedLinkIds = new Set(last.links.map((link) => link.id))
      return [...current.slice(0, -1), { ...last, links: [...last.links, ...deletedLinks.filter((link) => !savedLinkIds.has(link.id))] }]
    })
    setUndoNoticeVisible(true)
    updateTopology(active.id, { links: active.links.filter((link) => !ids.has(link.id)) })
  }, [active, editMode, updateTopology, setUndoHistory, setUndoNoticeVisible])
  const onConnect = useCallback((connection: Connection) => {
    if (active && editMode && connection.source && connection.target) setLinkForm({ ...emptyLink, source: connection.source, target: connection.target, sourceHandle: connection.sourceHandle ?? undefined, targetHandle: connection.targetHandle ?? undefined })
  }, [active, editMode, setLinkForm])

  const addNode = () => {
    if (!active) return
    const node: TopologyNode = { id: `node-${Date.now()}`, x: 180 + active.nodes.length * 35, y: 180 + active.nodes.length * 25, label: 'new-device', name: 'Новое устройство', type: 'switch', color: manufacturers[0]?.color ?? '#22c55e', manufacturerId: manufacturers[0]?.id, handles: { ...defaultHandles } }
    beginNodeEdit(node, true)
  }
  const addGroup = () => {
    if (!active) return
    const group: TopologyNode = { id: `group-${Date.now()}`, x: 140, y: 160, label: 'Шкаф / группа', type: 'group', color: '#64748b', width: 480, height: 280, groupLabelPosition: 'top', handles: { top: 0, bottom: 0, left: 0, right: 0 } }
    beginNodeEdit(group, true)
  }
  const addText = () => {
    if (!active) return
    const textNode: TopologyNode = { id: `text-${Date.now()}`, x: 220, y: 220, label: 'Новый текст', text: 'Новый текст', type: 'text', color: settings.theme === 'dark' ? '#e7ecf4' : '#18202c', fontSize: 18, handles: { top: 0, bottom: 0, left: 0, right: 0 } }
    beginNodeEdit(textNode, true)
  }
  const copySelected = useCallback(() => {
    if (!active) return
    const selectedIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id))
    setCopiedNodes(active.nodes.filter((node) => selectedIds.has(node.id)).map((node) => ({ ...node })))
  }, [active, nodes, setCopiedNodes])
  const pasteNodes = useCallback(() => {
    if (!active || !copiedNodes.length || !editMode) return
    const timestamp = Date.now()
    const copies = copiedNodes.map((source, index) => ({ ...source, id: `node-${timestamp}-${index}`, x: source.x + 40, y: source.y + 40, label: `${source.label} — копия`, switchId: undefined }))
    updateTopology(active.id, { nodes: [...active.nodes, ...copies] })
    setCopiedNodes(copies)
  }, [active, copiedNodes, editMode, updateTopology, setCopiedNodes])
  const restoreDeletion = useCallback(() => {
    const snapshot = undoHistory.at(-1)
    if (!snapshot) return
    const topology = topologies.find((item) => item.id === snapshot.topologyId)
    if (!topology) return
    if (snapshot.positions?.some((position) => { const node = topology.nodes.find((item) => item.id === position.id); return !node || node.x !== position.after.x || node.y !== position.after.y })) { alert('Положение узлов уже изменилось. Отмена остановлена, чтобы не затереть новые изменения.'); return }
    const nodeIds = new Set(topology.nodes.map((node) => node.id))
    const linkIds = new Set(topology.links.map((link) => link.id))
    updateTopology(topology.id, {
      nodes: [...topology.nodes.map((node) => { const position = snapshot.positions?.find((item) => item.id === node.id); return position ? { ...node, ...position.before } : node }), ...snapshot.nodes.filter((node) => !nodeIds.has(node.id))],
      links: [...topology.links, ...snapshot.links.filter((link) => !linkIds.has(link.id))],
    })
    setUndoHistory((history) => history.slice(0, -1))
    setUndoNoticeVisible(false)
  }, [topologies, undoHistory, updateTopology, setUndoHistory, setUndoNoticeVisible])
  useEffect(() => {
    if (!undoNoticeVisible) return
    const timer = window.setTimeout(() => setUndoNoticeVisible(false), 8000)
    return () => window.clearTimeout(timer)
  }, [undoNoticeVisible])
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target
      const isFormField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLButtonElement || (target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('input, textarea, select, button, [contenteditable="true"]'))))
      if (!editMode || isFormField) return
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
        event.preventDefault()
        restoreDeletion()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyC') { event.preventDefault(); copySelected() }
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyV') { event.preventDefault(); pasteNodes() }
      if (event.key === 'Delete') {
        const nodeIds = new Set(nodes.filter((node) => node.selected).map((node) => node.id))
        const edgeIds = new Set(edges.filter((edge) => edge.selected).map((edge) => edge.id))
        if (active && (nodeIds.size || edgeIds.size)) {
          event.preventDefault()
          const deletedNodes = active.nodes.filter((node) => nodeIds.has(node.id))
          const deletedLinks = active.links.filter((link) => nodeIds.has(link.source) || nodeIds.has(link.target) || edgeIds.has(link.id))
          pushDeletion({ topologyId: active.id, nodes: deletedNodes, links: deletedLinks, message: nodeIds.size ? `Удалено узлов: ${nodeIds.size}` : `Удалено связей: ${edgeIds.size}` })
          updateTopology(active.id, { nodes: active.nodes.filter((node) => !nodeIds.has(node.id)), links: active.links.filter((link) => !nodeIds.has(link.source) && !nodeIds.has(link.target) && !edgeIds.has(link.id)) })
        }
      }
    }
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler)
  })
  const deleteNodeWithUndo = (nodeId: string) => {
    if (!active) return
    const deletedNodes = active.nodes.filter((node) => node.id === nodeId)
    const deletedLinks = active.links.filter((link) => link.source === nodeId || link.target === nodeId)
    pushDeletion({ topologyId: active.id, nodes: deletedNodes, links: deletedLinks, message: `Удалено узлов: ${deletedNodes.length}` })
    updateTopology(active.id, { nodes: active.nodes.filter((node) => node.id !== nodeId), links: active.links.filter((link) => link.source !== nodeId && link.target !== nodeId) })
  }
  const deleteLinkWithUndo = (linkId: string | undefined) => {
    if (!active || !linkId) return
    const deletedLinks = active.links.filter((link) => link.id === linkId)
    pushDeletion({ topologyId: active.id, nodes: [], links: deletedLinks, message: `Удалено связей: ${deletedLinks.length}` })
    updateTopology(active.id, { links: active.links.filter((link) => link.id !== linkId) })
  }
  const saveLink = (event: FormEvent) => {
    event.preventDefault()
    if (!active || !linkForm || !linkForm.source || !linkForm.target || linkForm.source === linkForm.target) return
    const link: TopologyLink = { ...linkForm, id: linkForm.id ?? `link-${Date.now()}`, label: linkForm.label || undefined }
    updateTopology(active.id, { links: linkForm.id ? active.links.map((item) => item.id === link.id ? link : item) : [...active.links, link] }); setLinkForm(null)
  }
  const currentNode = nodeDraft
  const viewingNode = active?.nodes.find((node) => node.id === viewingNodeId)
  const viewingDevice = switches.find((device) => device.id === viewingNode?.switchId)
  const viewingWebUrl = resolveWebUrl(viewingNode?.webUrl, viewingDevice?.webUrl)
  const draftLinkedDevice = switches.find((device) => device.id === currentNode?.switchId)
  const openSshForNode = (node: TopologyNode) => {
    const path = viewingDevice?.accessMethods?.includes('ssh') ? `/terminal/${encodeURIComponent(viewingDevice.id)}` : node.ip?.trim() ? `/terminal?host=${encodeURIComponent(node.ip.trim())}` : ''
    if (path) window.open(`${window.location.origin}${window.location.pathname}#${path}`, '_blank', 'noopener')
  }
  const createTopology = () => { const name = prompt('Название новой схемы'); if (name?.trim()) navigate(`/topology/${addTopology(name.trim())}`) }
  const saveStatusLabel = saveState.status === 'saving' ? 'Сохранение…' : saveState.status === 'dirty' ? 'Не сохранено' : saveState.status === 'error' ? 'Ошибка сохранения' : saveState.status === 'conflict' ? 'Конфликт изменений' : 'Сохранено'
  const clearTrace = () => {
    if (!highlightedDevice && !highlightedPort && !highlightedNode) return
    const next = new URLSearchParams(searchParams)
    next.delete('node')
    next.delete('device')
    next.delete('port')
    setSearchParams(next, { replace: true })
  }
  const selectViewNode = (nodeId: string, additive: boolean) => {
    const selectedNode = nodes.find((node) => node.id === nodeId)
    const isTracedNode = selectedNode && (selectedNode.data.switchId === highlightedDevice || selectedNode.data.ip === highlightedDevice)
    if (highlightedDevice && !isTracedNode) clearTrace()
    const selectedIds = new Set(additive ? nodes.filter((node) => node.selected).map((node) => node.id) : [])
    if (additive && selectedIds.has(nodeId)) selectedIds.delete(nodeId)
    else selectedIds.add(nodeId)
    setNodes((current) => current.map((node) => ({ ...node, selected: selectedIds.has(node.id) })))
    setEdges((current) => current.map((edge) => { const related = selectedIds.has(edge.source) || selectedIds.has(edge.target); return { ...edge, selected: related } }))
    setViewingNodeId(selectedIds.has(nodeId) ? nodeId : null)
  }
  const clearViewSelection = () => {
    clearTrace()
    setViewingNodeId(null)
    setNodes((current) => current.map((node) => ({ ...node, selected: false })))
    setEdges((current) => current.map((edge) => ({ ...edge, selected: false })))
  }

  return <div ref={workspaceRef} className={`topology-page ${expanded ? 'workspace-expanded' : ''}`}>
    <header className="page-header compact">
      <div><p className="eyebrow">Редактор сети</p><h1>Схемы</h1>{highlightedPort && <p className="trace-hint"><Cable size={14} /> Трассировка от порта {highlightedPort}</p>}</div>
      <div className="topology-toolbar" role="group" aria-label="Управление схемой">
        <div className="topology-tool-group" role="group" aria-label="Режим работы">
          <button className="icon-button topology-tool" title="Просмотр" aria-label="Просмотр" aria-pressed={!editMode} onClick={() => setEditMode(false)}><Eye size={16} /></button>
          <button className="icon-button topology-tool" title="Редактирование" aria-label="Редактирование" aria-pressed={editMode} onClick={() => setEditMode(true)}><Edit3 size={16} /></button>
        </div>
        <div className="topology-tool-group" role="group" aria-label="Вид рабочей области">
          <button className="icon-button topology-tool" title={listCollapsed ? 'Показать список схем' : 'Скрыть список схем'} aria-label={listCollapsed ? 'Показать список схем' : 'Скрыть список схем'} aria-controls="topology-scheme-list" aria-expanded={!listCollapsed} onClick={() => setListCollapsed(!listCollapsed)}>{listCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>
          <button ref={expandButtonRef} className="icon-button topology-tool" title={expanded ? 'Выйти из полного экрана (Esc)' : 'На весь экран'} aria-label={expanded ? 'Выйти из полного экрана (Esc)' : 'На весь экран'} aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        </div>
        {editMode && <div className="topology-tool-group" role="group" aria-label="Инструменты редактора">
          <button className="icon-button topology-tool" title="Копировать выбранные узлы (Ctrl+C)" aria-label="Копировать выбранные узлы" onClick={copySelected} disabled={!nodes.some((node) => node.selected)}><Copy size={16} /></button>
          <button className="icon-button topology-tool" title="Вставить узлы (Ctrl+V)" aria-label="Вставить узлы" onClick={pasteNodes} disabled={!copiedNodes.length}><Box size={16} /></button>
          <button className="icon-button topology-tool" title="Добавить связь" aria-label="Добавить связь" onClick={() => setLinkForm({ ...emptyLink })}><Cable size={16} /></button>
          <button className="icon-button topology-tool" title="Добавить группу" aria-label="Добавить группу" onClick={addGroup}><Group size={16} /></button>
          <button className="icon-button topology-tool" title="Добавить текст" aria-label="Добавить текст" onClick={addText}><Type size={16} /></button>
          <button className="icon-button topology-tool primary" title="Добавить узел" aria-label="Добавить узел" onClick={addNode}><Plus size={17} /></button>
        </div>}
      </div>
    </header>
    <div className={`topology-workspace ${listCollapsed ? 'list-collapsed' : ''}`}><aside id="topology-scheme-list" className="topology-list" hidden={listCollapsed}><div className="section-title"><span>Все схемы</span>{editMode && <button className="icon-button" onClick={createTopology} aria-label="Создать схему"><Plus size={17} /></button>}</div><div className="topology-search"><Search size={14} /><input aria-label="Поиск схем" value={topologyQuery} onChange={(event) => setTopologyQuery(event.target.value)} placeholder="Поиск схем..." /></div><div className="topology-items">{filteredTopologies.map((item) => <button key={item.id} className={`topology-item ${item.id === active?.id ? 'active' : ''}`} onClick={() => navigate(`/topology/${item.id}`)}><span><strong>{item.name}</strong><small>{item.nodes.length} узлов · {item.links.length} связей</small></span></button>)}</div>{topologyQuery && !filteredTopologies.length && <p className="list-empty">Схемы не найдены</p>}{active && editMode && <div className="topology-manage"><button onClick={() => { const name = prompt('Новое название', active.name); if (name?.trim()) updateTopology(active.id, { name: name.trim() }) }}><Edit3 size={15} /> Переименовать</button><SafeAction className="danger-text" title={`Удалить схему «${active.name}»`} details={`Удалится узлов: ${active.nodes.length}, связей: ${active.links.length}. Оборудование в шкафах останется; ссылки устройств на эту схему будут очищены.`} onConfirm={() => { deleteTopology(active.id); navigate('/topology') }}><Trash2 size={15} /> Удалить</SafeAction></div>}</aside>
      <section className="canvas-panel">{active ? <><div className="canvas-title"><div><strong>{active.name}</strong><span>{active.description || (editMode ? 'Двойной клик — свойства. Перемещения сохраняются автоматически.' : 'Нажмите узел для просмотра. Для изменений включите редактирование.')}</span></div><span className={`autosave save-${saveState.status}`} role="status" title={saveState.message}><Save size={14} /> {saveStatusLabel}</span></div><div className="flow-wrap"><ReactFlow<DeviceFlowNode, LinkFlowEdge> nodes={layeredNodes} edges={layeredEdges} zIndexMode="manual" nodeTypes={nodeTypes} edgeTypes={edgeTypes} onInit={setFlowInstance} connectionMode={ConnectionMode.Loose} snapToGrid snapGrid={[20, 20]} multiSelectionKeyCode={['Control', 'Meta']} selectionKeyCode={null} selectionOnDrag={editMode} selectionMode={SelectionMode.Partial} panOnDrag={editMode ? [1, 2] : true} nodesDraggable={editMode} nodesConnectable={editMode} elementsSelectable onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onNodeDragStop={onNodeDragStop} onNodesDelete={onNodesDelete} onEdgesDelete={onEdgesDelete} deleteKeyCode={null} onConnect={onConnect} onNodeDoubleClick={(_, node) => { if (!editMode) return; const source = active.nodes.find((item) => item.id === node.id); if (source) beginNodeEdit(source) }} onEdgeDoubleClick={(_, edge) => { if (!editMode) return; const link = active.links.find((item) => item.id === edge.id); if (link) setLinkForm({ ...link }) }} onNodeClick={(event, node) => { if (!editMode) selectViewNode(node.id, event.ctrlKey || event.metaKey) }} onPaneClick={() => { if (!editMode) clearViewSelection() }} zoomOnDoubleClick={false} colorMode={settings.theme}>{flowBackground.hidden ? null : <Background gap={20} size={1} variant={flowBackground.variant} />}<Controls /><MiniMap pannable zoomable nodeColor={(node) => String(node.data?.color ?? '#64748b')} /></ReactFlow></div></> : <div className="empty-state"><Network size={42} /><h2>Нет схем</h2><button className="button primary" onClick={createTopology}>Создать схему</button></div>}</section>
    </div>
    {currentNode && currentNode.type !== 'text' && active && <Modal title="Настройка узла" onClose={closeNodeEditor}><form className="form-grid" onSubmit={saveNodeDraft}>{currentNode.type === 'group' ? <label className="full">Наименование<input value={currentNode.label} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, label: event.target.value } : node) })} /></label> : <><label className="full">Наименование<input value={currentNode.name ?? ''} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, name: event.target.value } : node) })} /></label><label className="full">Имя хоста<input value={currentNode.label} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, label: event.target.value } : node) })} /></label></>}{currentNode.type !== 'group' && <label>Тип<select value={currentNode.type} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, type: event.target.value as DeviceType } : node) })}>{Object.entries(deviceLabels).filter(([value]) => value !== 'group').map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}<label>Цвет<input type="color" value={currentNode.color} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, color: event.target.value } : node) })} /></label>{currentNode.type !== 'group' && <label className="full">Связанное устройство<div className="linked-device-picker"><input aria-label="Фильтр связанных устройств" placeholder="Фильтр: IP" value={deviceFilter} onChange={(event) => setDeviceFilter(event.target.value)} /><select value={currentNode.switchId ?? ''} onChange={(event) => { const device = switches.find((item) => item.id === event.target.value); updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, switchId: device?.id, ip: device?.ip || node.ip, label: device?.hostname || node.label, manufacturerId: device?.manufacturerId || node.manufacturerId, color: manufacturers.find((item) => item.id === device?.manufacturerId)?.color ?? node.color } : node) }) }}><option value="">Не связано</option>{deviceOptions.map((device) => <option key={device.id} value={device.id}>{device.hostname}{device.ip ? ` · ${device.ip}` : ''}</option>)}</select></div></label>}{currentNode.type !== 'group' && <label>Производитель<select value={currentNode.manufacturerId ?? ''} onChange={(event) => { const vendor = manufacturers.find((item) => item.id === event.target.value); updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, manufacturerId: vendor?.id, color: vendor?.color ?? node.color } : node) }) }}><option value="">Не выбран</option>{manufacturers.filter((item) => item.deviceTypes.includes(currentNode.type)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}{currentNode.type !== 'group' && <label className="full">IP-адрес<input value={currentNode.ip ?? ''} onChange={(event) => { const ip = event.target.value; const device = linkedDeviceForIp(switches, ip, currentNode.switchId); updateNodeDraft(active.id, { nodes: draftNodes.map((node) => { if (node.id !== currentNode.id) return node; if (!device) return { ...node, ip, switchId: undefined }; if (device.id === node.switchId) return { ...node, ip }; return { ...node, ip, switchId: device.id, label: device.hostname || node.label, manufacturerId: device.manufacturerId || node.manufacturerId, color: manufacturers.find((item) => item.id === device.manufacturerId)?.color ?? node.color } }) }) }} /></label>}{currentNode.type !== 'group' && <label className="full">Веб-интерфейс узла<input type="url" maxLength={2048} value={currentNode.webUrl ?? ''} onChange={(event) => { setNodeDraft({ ...currentNode, webUrl: event.target.value }); setNodeError('') }} placeholder="https://10.109.33.48:8443/" /><small>Собственный HTTP/HTTPS-адрес без логина и пароля. Пустое поле — использовать адрес связанного устройства, если он задан.</small>{!currentNode.webUrl?.trim() && draftLinkedDevice?.webUrl && <small className="web-url-preview">Из устройства {draftLinkedDevice.hostname}: {draftLinkedDevice.webUrl}</small>}</label>}{currentNode.type !== 'group' && <label className="full">ICMP-проверка<select value={currentNode.ping === undefined ? 'inherit' : currentNode.ping ? 'on' : 'off'} onChange={(event) => { const value = event.target.value; updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, ping: value === 'inherit' ? undefined : value === 'on' } : node) }) }}><option value="inherit">Как в настройках</option><option value="on">Включена</option><option value="off">Отключена</option></select></label>}{currentNode.type === 'group' && <><label>Положение названия<select value={currentNode.groupLabelPosition ?? 'top'} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, groupLabelPosition: event.target.value as 'top' | 'center' } : node) })}><option value="top">Сверху по центру</option><option value="center">По центру</option></select></label><p className="group-resize-help full">Размер группы изменяется маркерами по краям прямо на холсте.</p></>}{currentNode.type !== 'group' && <div className="handle-settings full"><strong>Точки подключения</strong><span>Укажите количество точек на каждой стороне узла</span><div>{(['top', 'bottom', 'left', 'right'] as HandleSide[]).map((side) => <label key={side}>{side === 'top' ? 'Сверху' : side === 'bottom' ? 'Снизу' : side === 'left' ? 'Слева' : 'Справа'}<input type="number" min="0" max="8" value={(currentNode.handles ?? defaultHandles)[side]} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, handles: { ...(node.handles ?? defaultHandles), [side]: Math.max(0, Math.min(8, Number(event.target.value))) } } : node) })} /></label>)}</div></div>}{nodeError && <p className="field-error full" role="alert">{nodeError}</p>}<div className="modal-actions full">{!nodeIsNew && <button type="button" className="button danger-button" onClick={() => { deleteNodeWithUndo(currentNode.id); closeNodeEditor() }}><Trash2 size={16} /> Удалить</button>}<button className="button" type="button" onClick={closeNodeEditor}>Отмена</button><button className="button primary" type="submit">Сохранить</button></div></form></Modal>}
    {currentNode?.type === 'text' && active && <Modal title="Настройка текста" onClose={closeNodeEditor}><form className="form-grid" onSubmit={saveNodeDraft}><label className="full">Текст<textarea autoFocus value={currentNode.label} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, label: event.target.value, text: event.target.value } : node) })} /></label><label>Цвет<input type="color" value={currentNode.color} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, color: event.target.value } : node) })} /></label><label>Размер шрифта<input type="number" min={12} max={96} value={currentNode.fontSize ?? 18} onChange={(event) => updateNodeDraft(active.id, { nodes: draftNodes.map((node) => node.id === currentNode.id ? { ...node, fontSize: Number(event.target.value) } : node) })} /></label>{nodeError && <p className="field-error full" role="alert">{nodeError}</p>}<div className="modal-actions full"><button type="button" className="button" onClick={closeNodeEditor}>Отмена</button><button className="button primary" type="submit">Сохранить</button></div></form></Modal>}
     {viewingNode && <aside className="node-inspector"><button className="icon-button node-inspector-close" onClick={clearViewSelection} aria-label="Закрыть сведения об узле"><X size={16} /></button><div className="node-view-summary"><span className="flow-icon" style={{ '--node-color': viewingNode.color } as React.CSSProperties}><NodeTypeIcon type={viewingNode.type} size={22} /></span><div><strong>{viewingNode.name || viewingNode.label}</strong>{viewingNode.name && <span>{viewingNode.label}</span>}<span>{viewingNode.ip || 'IP-адрес не указан'}</span></div></div><small>{deviceLabels[viewingNode.type]}</small>{pingStates[viewingNode.id] && <div className="node-ping-details"><strong>{pingTitle(pingStates[viewingNode.id])}</strong><span>Нет ответа на ICMP не всегда означает, что устройство выключено.</span><button className="button" disabled={pingChecking} onClick={refreshPing}>{pingChecking ? 'Проверка…' : 'Проверить сейчас'}</button></div>}{viewingNode.ip?.trim() || viewingDevice?.accessMethods?.includes('ssh') ? <button className="button" onClick={() => openSshForNode(viewingNode)}>Подключиться по SSH</button> : <button className="button" disabled>SSH недоступен — укажите IP или свяжите устройство</button>}{viewingWebUrl ? <div className="node-web-details"><WebInterfaceLink url={viewingWebUrl} /><small className="web-url-preview">{viewingNode.webUrl?.trim() ? 'Адрес узла' : `Из устройства ${viewingDevice?.hostname ?? ''}`}: {viewingWebUrl}</small></div> : <small>Веб-интерфейс не задан. Укажите URL в свойствах узла или связанного устройства.</small>}</aside>}
    {undoNoticeVisible && undoHistory.length > 0 && <div className="undo-toast" role="status"><span>{undoHistory.at(-1)?.message}</span><button className="button" onClick={restoreDeletion}>Отменить (Ctrl+Z)</button><button className="icon-button" onClick={() => setUndoNoticeVisible(false)} aria-label="Закрыть уведомление"><X size={15} /></button></div>}
    {linkForm && active && <Modal title={linkForm.id ? 'Редактировать связь' : 'Новая связь'} onClose={() => setLinkForm(null)}><form className="form-grid" onSubmit={saveLink}><label>От устройства<select required value={linkForm.source} onChange={(event) => setLinkForm({ ...linkForm, source: event.target.value })}><option value="">Выберите</option>{active.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></label><label>Порт источника<input required value={linkForm.sourcePort} onChange={(event) => setLinkForm({ ...linkForm, sourcePort: event.target.value })} placeholder="1/0/1" /></label><label>К устройству<select required value={linkForm.target} onChange={(event) => setLinkForm({ ...linkForm, target: event.target.value })}><option value="">Выберите</option>{active.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></label><label>Порт назначения<input required value={linkForm.targetPort} onChange={(event) => setLinkForm({ ...linkForm, targetPort: event.target.value })} placeholder="1/0/48" /></label><label>Тип кабеля<select value={linkForm.cableType} onChange={(event) => setLinkForm({ ...linkForm, cableType: event.target.value as CableType })}>{Object.entries(cableLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="full">Комментарий<input value={linkForm.label ?? ''} onChange={(event) => setLinkForm({ ...linkForm, label: event.target.value })} placeholder="Магистраль, патч-панель..." /></label><label className="checkbox full"><input type="checkbox" checked={linkForm.showLabel !== false} onChange={(event) => setLinkForm({ ...linkForm, showLabel: event.target.checked })} /> Показывать на схеме</label><div className="modal-actions full">{linkForm.id && <button type="button" className="button danger-button" onClick={() => { deleteLinkWithUndo(linkForm.id); setLinkForm(null) }}><Trash2 size={16} /> Удалить</button>}<button type="button" className="button" onClick={() => setLinkForm(null)}>Отмена</button><button className="button primary">Сохранить</button></div></form></Modal>}
  </div>
}
