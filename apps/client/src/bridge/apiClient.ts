export interface ApiStatsDTO { vitality: number; strength: number; agility: number; }
export interface ApiAuthCharacterDTO { id: string; name: string; level: number; xp: number; stats: ApiStatsDTO; }
export interface ApiAuthResponse { accessToken: string; character: ApiAuthCharacterDTO; }
export interface ApiCharacterDTO extends ApiAuthCharacterDTO { updatedAt: string; }
export interface ApiInventoryItemDTO { id: string; itemDefId: string; quantity: number; metadata: Record<string, unknown>; }
export interface ApiPlacedBuildingDTO { plotId: string; buildingId: string; level: number; }
export interface ApiSettlementStateDTO {
  schemaVersion: number;
  gridData: Record<string, unknown>;
  buildings: ApiPlacedBuildingDTO[];
  updatedAt: string;
}
export interface ApiCharacterProfileResponse {
  character: ApiCharacterDTO;
  inventoryItems: ApiInventoryItemDTO[];
  settlementState: ApiSettlementStateDTO;
}
export interface ApiSettlementMutationResponse {
  settlementState: ApiSettlementStateDTO;
  inventoryItems: ApiInventoryItemDTO[];
}
export interface ApiCraftResponse { craftedItemId: string; inventoryItems: ApiInventoryItemDTO[]; }

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
export const API_BASE_URL =
  rawBaseUrl !== undefined ? rawBaseUrl.replace(/\/+$/, '') : 'http://localhost:8080';

let accessToken: string | null = null;
let inFlightRefresh: Promise<string | null> | null = null;
let unauthenticatedHandler: (() => void) | null = null;

export function clearAccessToken(): void {
  accessToken = null;
}

export function setUnauthenticatedHandler(handler: (() => void) | null): void {
  unauthenticatedHandler = handler;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStatsDTO(value: unknown): value is ApiStatsDTO {
  return (
    isRecord(value) &&
    typeof value.vitality === 'number' &&
    typeof value.strength === 'number' &&
    typeof value.agility === 'number'
  );
}

function isAuthCharacterDTO(value: unknown): value is ApiAuthCharacterDTO {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.level === 'number' &&
    typeof value.xp === 'number' &&
    isStatsDTO(value.stats)
  );
}

function isAuthResponse(value: unknown): value is ApiAuthResponse {
  return isRecord(value) && typeof value.accessToken === 'string' && value.accessToken.length > 0 && isAuthCharacterDTO(value.character);
}

function isRefreshResponse(value: unknown): value is { accessToken: string } {
  return isRecord(value) && typeof value.accessToken === 'string' && value.accessToken.length > 0;
}

function isInventoryItemDTO(value: unknown): value is ApiInventoryItemDTO {
  return isRecord(value) && typeof value.id === 'string' && typeof value.itemDefId === 'string' && typeof value.quantity === 'number' && isRecord(value.metadata);
}

function isPlacedBuildingDTO(value: unknown): value is ApiPlacedBuildingDTO {
  return isRecord(value) && typeof value.plotId === 'string' && typeof value.buildingId === 'string' && typeof value.level === 'number';
}

function isSettlementStateDTO(value: unknown): value is ApiSettlementStateDTO {
  return (
    isRecord(value) &&
    typeof value.schemaVersion === 'number' &&
    isRecord(value.gridData) &&
    Array.isArray(value.buildings) &&
    value.buildings.every(isPlacedBuildingDTO) &&
    typeof value.updatedAt === 'string'
  );
}

function isCharacterProfileResponse(value: unknown): value is ApiCharacterProfileResponse {
  if (!isRecord(value) || !isAuthCharacterDTO(value.character)) {
    return false;
  }
  const charRecord = value.character as unknown as Record<string, unknown>;
  return (
    typeof charRecord.updatedAt === 'string' &&
    Array.isArray(value.inventoryItems) &&
    value.inventoryItems.every(isInventoryItemDTO) &&
    isSettlementStateDTO(value.settlementState)
  );
}

function isSettlementMutationResponse(value: unknown): value is ApiSettlementMutationResponse {
  return isRecord(value) && isSettlementStateDTO(value.settlementState) && Array.isArray(value.inventoryItems) && value.inventoryItems.every(isInventoryItemDTO);
}

function isCraftResponse(value: unknown): value is ApiCraftResponse {
  return isRecord(value) && typeof value.craftedItemId === 'string' && Array.isArray(value.inventoryItems) && value.inventoryItems.every(isInventoryItemDTO);
}

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }
  const text = await response.text();
  if (text.trim() === '') {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'invalid JSON payload';
    throw new ApiError(response.status, `Malformed response from server (${detail}).`);
  }
}

function extractErrorMessage(payload: unknown, fallbackStatus: number): string {
  if (isRecord(payload) && typeof payload.error === 'string' && payload.error.trim() !== '') {
    return payload.error;
  }
  return `Request failed with HTTP ${fallbackStatus}.`;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (inFlightRefresh !== null) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async (): Promise<string | null> => {
    const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      accessToken = null;
      return null;
    }
    const payload = await parseResponseBody(response);
    if (!isRefreshResponse(payload)) {
      accessToken = null;
      return null;
    }
    accessToken = payload.accessToken;
    return accessToken;
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

async function executeFetch(path: string, init: RequestInit, tokenOverride: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!path.startsWith('/api/auth/') && tokenOverride !== null) {
    headers.set('Authorization', `Bearer ${tokenOverride}`);
  }
  return fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: 'include' });
}

async function requestJson<T>(path: string, init: RequestInit, validate: (value: unknown) => value is T): Promise<T> {
  let response = await executeFetch(path, init, accessToken);
  if (response.status === 401 && !path.startsWith('/api/auth/')) {
    const nextToken = await refreshAccessToken();
    if (nextToken === null) {
      unauthenticatedHandler?.();
      throw new ApiError(401, 'Your session has expired. Please sign in again.');
    }
    response = await executeFetch(path, init, nextToken);
  }

  const payload = await parseResponseBody(response);
  if (!response.ok) {
    throw new ApiError(response.status, extractErrorMessage(payload, response.status));
  }
  if (!validate(payload)) {
    throw new ApiError(response.status, 'Unexpected response format from server.');
  }
  return payload;
}

export async function postRegister(email: string, password: string, characterName: string): Promise<ApiAuthResponse> {
  const payload = await requestJson('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, characterName }) }, isAuthResponse);
  accessToken = payload.accessToken;
  return payload;
}

export async function postLogin(email: string, password: string): Promise<ApiAuthResponse> {
  const payload = await requestJson('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, isAuthResponse);
  accessToken = payload.accessToken;
  return payload;
}

export async function postLogout(): Promise<void> {
  try {
    const response = await executeFetch('/api/auth/logout', { method: 'POST' }, null);
    if (!response.ok && response.status !== 204) {
      const payload = await parseResponseBody(response);
      throw new ApiError(response.status, extractErrorMessage(payload, response.status));
    }
  } finally {
    accessToken = null;
  }
}

export async function getCharacterProfile(): Promise<ApiCharacterProfileResponse> {
  return requestJson('/api/character', { method: 'GET' }, isCharacterProfileResponse);
}

export async function postBuildStructure(plotId: string, buildingId: string): Promise<ApiSettlementMutationResponse> {
  return requestJson('/api/settlement/build', { method: 'POST', body: JSON.stringify({ plotId, buildingId }) }, isSettlementMutationResponse);
}

export async function postUpgradeStructure(plotId: string): Promise<ApiSettlementMutationResponse> {
  return requestJson('/api/settlement/upgrade', { method: 'POST', body: JSON.stringify({ plotId }) }, isSettlementMutationResponse);
}

export async function postCraftItem(itemId: string): Promise<ApiCraftResponse> {
  return requestJson('/api/crafting/craft', { method: 'POST', body: JSON.stringify({ itemId }) }, isCraftResponse);
}
