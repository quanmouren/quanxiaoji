export type UserWeatherLocation = { name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone?: string }
export type UserWeatherSnapshot = { location: UserWeatherLocation; temperature: number; apparentTemperature: number; code: number; windSpeed: number; observedAt: string }

const WEATHER_CACHE_MS = 15 * 60_000
const weatherCache = new Map<string, { expiresAt: number; value: UserWeatherSnapshot }>()
const weatherLabels: Record<number, string> = {
  0: '晴朗', 1: '大致晴朗', 2: '局部多云', 3: '阴天', 45: '有雾', 48: '冻雾',
  51: '毛毛雨', 53: '中等毛毛雨', 55: '较强毛毛雨', 56: '冻毛毛雨', 57: '较强冻毛毛雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '较强冻雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
  80: '阵雨', 81: '中等阵雨', 82: '强阵雨', 85: '阵雪', 86: '强阵雪',
  95: '雷雨', 96: '伴有小冰雹的雷雨', 99: '伴有大冰雹的雷雨',
}

export function describeWeatherCode(code: number) { return weatherLabels[code] ?? '天气状况未知' }

export async function searchWeatherLocations(query: string, signal?: AbortSignal): Promise<UserWeatherLocation[]> {
  const value = query.trim()
  if (value.length < 2) return []
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.search = new URLSearchParams({ name: value, count: '10', language: 'zh', format: 'json' }).toString()
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`城市搜索失败（${response.status}）`)
  const data = await response.json() as { results?: Array<{ name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number; timezone?: string }> }
  return (data.results ?? []).filter((item) => item.name && Number.isFinite(item.latitude) && Number.isFinite(item.longitude)).map((item) => ({
    name: item.name!, admin1: item.admin1, country: item.country, latitude: item.latitude!, longitude: item.longitude!, timezone: item.timezone,
  }))
}

export async function fetchCurrentWeather(location: UserWeatherLocation, signal?: AbortSignal): Promise<UserWeatherSnapshot> {
  const cacheKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)}`
  const cached = weatherCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(location.latitude), longitude: String(location.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
    timezone: location.timezone || 'auto', forecast_days: '1',
  }).toString()
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`天气查询失败（${response.status}）`)
  const data = await response.json() as { current?: { time?: string; temperature_2m?: number; apparent_temperature?: number; weather_code?: number; wind_speed_10m?: number } }
  const current = data.current
  if (!current || !Number.isFinite(current.temperature_2m) || !Number.isFinite(current.weather_code)) throw new Error('天气服务没有返回有效的当前天气')
  const result: UserWeatherSnapshot = {
    location,
    temperature: current.temperature_2m!,
    apparentTemperature: Number.isFinite(current.apparent_temperature) ? current.apparent_temperature! : current.temperature_2m!,
    code: current.weather_code!,
    windSpeed: Number.isFinite(current.wind_speed_10m) ? current.wind_speed_10m! : 0,
    observedAt: current.time || new Date().toISOString(),
  }
  weatherCache.set(cacheKey, { expiresAt: Date.now() + WEATHER_CACHE_MS, value: result })
  return result
}

export function formatWeatherContext(weather: UserWeatherSnapshot) {
  const location = [weather.location.name, weather.location.admin1, weather.location.country].filter(Boolean).join('，')
  return `【用户所在地当前天气】城市：${location}；天气：${describeWeatherCode(weather.code)}；气温：${weather.temperature}°C；体感：${weather.apparentTemperature}°C；风速：${weather.windSpeed} km/h；数据时间：${weather.observedAt}。这是用户所在城市的近期天气信息。可以在对话相关时自然参考，但不要每次回复都播报天气，也不要把它误认为角色所在地天气。`
}
