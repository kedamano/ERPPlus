import { describe, it, expect } from 'vitest'
import { hasPermission, hasAnyPermission, hasAllPermissions, hasMenuAccess, hasMenuOrChildAccess, parsePermissions } from '@/utils/permissions'

describe('permissions utils', () => {
  describe('parsePermissions', () => {
    it(' parses JSON string to array ', () => {
      expect(parsePermissions('["hr","crm"]')).toEqual(['hr', 'crm'])
    })
    it(' returns array as-is ', () => {
      expect(parsePermissions(['hr'])).toEqual(['hr'])
    })
    it(' returns empty array for null/empty ', () => {
      expect(parsePermissions(null)).toEqual([])
      expect(parsePermissions(undefined)).toEqual([])
    })
  })

  describe('hasPermission', () => {
    it(' returns true for wildcard "*" ', () => {
      expect(hasPermission(['*'], 'finance')).toBe(true)
      expect(hasPermission('["*"]', 'any.module')).toBe(true)
    })
    it(' returns true for exact match ', () => {
      expect(hasPermission(['hr', 'crm'], 'hr')).toBe(true)
    })
    it(' returns true for wildcard prefix ', () => {
      expect(hasPermission(['finance.*'], 'finance')).toBe(true)
    })
    it(' returns false for no match ', () => {
      expect(hasPermission(['hr'], 'finance')).toBe(false)
    })
    it(' returns false for empty permissions ', () => {
      expect(hasPermission([], 'hr')).toBe(false)
      expect(hasPermission(null, 'hr')).toBe(false)
    })
    it(' parent permission covers child but child does not cover parent ', () => {
      expect(hasPermission(['finance'], 'finance.gl')).toBe(true)
      expect(hasPermission(['finance.gl'], 'finance')).toBe(false)
      expect(hasPermission(['finance.gl'], 'finance.assets')).toBe(false)
    })
  })

  describe('menu hierarchy', () => {
    it(' parent menu covers child menu ', () => {
      expect(hasMenuAccess(['finance'], 'finance.gl')).toBe(true)
      expect(hasMenuAccess(['*'], 'finance.gl')).toBe(true)
    })
    it(' child menu does not cover parent menu ', () => {
      expect(hasMenuAccess(['finance.gl'], 'finance')).toBe(false)
    })
    it(' hasMenuOrChildAccess allows parent route for child menu ', () => {
      expect(hasMenuOrChildAccess(['finance.gl'], 'finance')).toBe(true)
      expect(hasMenuOrChildAccess(['dashboard'], 'finance')).toBe(false)
    })
    it(' fallback permissions follow the same hierarchy ', () => {
      expect(hasMenuAccess([], 'finance.gl', ['finance'], 'finance')).toBe(true)
      expect(hasMenuAccess([], 'finance', ['finance.gl'], 'finance')).toBe(false)
      expect(hasMenuOrChildAccess([], 'finance', ['finance.gl'], 'finance')).toBe(true)
    })
  })

  describe('hasAnyPermission', () => {
    it(' returns true if any permission matches ', () => {
      expect(hasAnyPermission(['hr', 'crm'], ['finance', 'crm'])).toBe(true)
    })
    it(' returns false if none match ', () => {
      expect(hasAnyPermission(['hr'], ['finance', 'crm'])).toBe(false)
    })
    it(' returns false for empty required list ', () => {
      expect(hasAnyPermission(['hr'], [])).toBe(false)
    })
  })

  describe('hasAllPermissions', () => {
    it(' returns true only if all match ', () => {
      expect(hasAllPermissions(['hr', 'crm'], ['hr', 'crm'])).toBe(true)
    })
    it(' returns false if some missing ', () => {
      expect(hasAllPermissions(['hr'], ['hr', 'crm'])).toBe(false)
    })
    it(' wildcard passes all ', () => {
      expect(hasAllPermissions(['*'], ['hr', 'crm', 'finance'])).toBe(true)
    })
  })
})
