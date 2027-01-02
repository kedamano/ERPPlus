export function buildTreeIndex(roots = []) {
  const byId = new Map()
  const parentById = new Map()
  const allNodes = []
  const walk = (nodes, parentId = null, depth = 0) => {
    for (const node of nodes || []) {
      byId.set(node.id, node)
      parentById.set(node.id, parentId)
      allNodes.push({ node, depth })
      if (node.children?.length) walk(node.children, node.id, depth + 1)
    }
  }
  walk(roots)
  return { byId, parentById, allNodes, total: allNodes.length }
}

export function collectExpandableIds(nodes, out = new Set()) {
  for (const node of nodes || []) {
    if (node.children?.length) {
      out.add(node.id)
      collectExpandableIds(node.children, out)
    }
  }
  return out
}

export function collectIdsAtDepth(nodes, maxDepth, depth = 0, out = new Set()) {
  for (const node of nodes || []) {
    if (node.children?.length && depth < maxDepth) {
      out.add(node.id)
      collectIdsAtDepth(node.children, maxDepth, depth + 1, out)
    }
  }
  return out
}

export function collectDescendants(node, out = []) {
  for (const child of node?.children || []) {
    out.push(child)
    collectDescendants(child, out)
  }
  return out
}

export function flattenTree(nodes, depth = 0, out = []) {
  for (const node of nodes || []) {
    out.push({ node, depth })
    if (node.children?.length) flattenTree(node.children, depth + 1, out)
  }
  return out
}

export function getPath(node, byId, parentById) {
  const path = []
  let current = node
  const seen = new Set()
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.unshift(current)
    const parentId = parentById.get(current.id)
    current = parentId ? byId.get(parentId) : null
  }
  return path
}

export function filterTree(nodes, keyword) {
  const q = String(keyword || '').trim().toLowerCase()
  if (!q) return { roots: nodes || [], matchedIds: new Set(), ancestorIds: new Set(), count: 0 }
  const matchedIds = new Set()
  const ancestorIds = new Set()
  const walk = (list, ancestors) => {
    const out = []
    for (const node of list || []) {
      const selfMatch = `${node.name || ''} ${node.code || ''}`.toLowerCase().includes(q)
      const children = walk(node.children || [], [...ancestors, node.id])
      if (selfMatch) {
        matchedIds.add(node.id)
        ancestors.forEach(id => ancestorIds.add(id))
        out.push({ ...node, children: node.children || [] })
      } else if (children.length) {
        out.push({ ...node, children })
      }
    }
    return out
  }
  const roots = walk(nodes, [])
  return { roots, matchedIds, ancestorIds, count: matchedIds.size }
}

export function flattenVisible(nodes, expandedIds, depth = 0, out = []) {
  for (const node of nodes || []) {
    out.push({ node, depth })
    if (node.children?.length && expandedIds.has(node.id)) {
      flattenVisible(node.children, expandedIds, depth + 1, out)
    }
  }
  return out
}

export function getUnitModuleKey(unitType) {
  if (unitType === 'project') return 'project'
  if (unitType === 'team') return 'team'
  return 'admin'
}
