import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { Alert } from './AppAlert';
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { MapFrame, type MapFrameHandle } from "./MapFrame";
import * as Location from "expo-location";
import { THEME } from "../../constants/theme";
import { type ScrollViewRef, useKeyboardAutoScroll } from "../../hooks/useKeyboardHeight";
import { CompactTextInput } from "./CompactTextInput";
import { FormFieldError } from "./FormFieldError";
import {
  formatPhotonProperties,
  reverseGeocodeCoordinates,
} from "../../utils/locationGeocoding";
import type { PhotonPlaceProperties } from "../../utils/locationGeocoding";
import {
  MapPin,
  Navigation,
  X,
  Check,
  Search,
  Compass,
  ArrowRight,
} from "lucide-react-native";

interface LocationPickerModalProps {
  visible: boolean;
  initialCoordinates?: [number, number]; // [longitude, latitude]
  initialAddressNote?: string;
  initialDetectedAddress?: string;
  title?: string;
  confirmButtonText?: string;
  disableExternalGeocoding?: boolean;
  onClose: () => void;
  onConfirm: (
    coordinates: [number, number],
    addressNote?: string,
    detectedAddress?: string,
  ) => void;
}

interface SearchPlaceItem {
  id: string;
  name: string;
  fullAddress: string;
  coordinates: [number, number]; // [longitude, latitude]
}

// Tâm bản đồ để người dùng bắt đầu tìm kiếm; không được dùng làm vị trí đã chọn.
const DEFAULT_LATITUDE = 10.9289;
const DEFAULT_LONGITUDE = 106.8595;

export const LocationPickerModal: React.FC<LocationPickerModalProps> = (props) =>
  props.visible ? <LocationPicker {...props} /> : null;

const LocationPicker: React.FC<LocationPickerModalProps> = ({
  visible,
  initialCoordinates: coordinatesOnOpen,
  initialAddressNote: addressOnOpen = "",
  initialDetectedAddress: detectedAddressOnOpen = "",
  title = "Ghim Vị Trí Cứu Nạn",
  confirmButtonText = "Xác nhận vị trí này",
  disableExternalGeocoding = false,
  onClose,
  onConfirm,
}) => {
  const [initialCoordinates] = useState(coordinatesOnOpen);
  const [initialDetectedAddress] = useState(detectedAddressOnOpen);
  const webViewRef = useRef<MapFrameHandle>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const selectionGeneration = useRef(0);
  const scrollRef = useRef<ScrollViewRef>(null);
  const scrollOffset = useRef(0);
  const keyboard = useKeyboardAutoScroll(scrollRef, scrollOffset, 80);

  const [longitude, setLongitude] = useState<number>(
    initialCoordinates ? initialCoordinates[0] : DEFAULT_LONGITUDE,
  );
  const [latitude, setLatitude] = useState<number>(
    initialCoordinates ? initialCoordinates[1] : DEFAULT_LATITUDE,
  );
  const [isLocationSelected, setIsLocationSelected] = useState<boolean>(Boolean(initialCoordinates));
  const [coordinateError, setCoordinateError] = useState<string | undefined>();
  const [manualAddressNote, setManualAddressNote] = useState<string | null>(
    addressOnOpen === initialDetectedAddress && initialDetectedAddress ? null : addressOnOpen,
  );
  const [detectedAddress, setDetectedAddress] = useState(initialDetectedAddress);
  const addressNote = manualAddressNote ?? detectedAddress;

  // Trạng thái tìm kiếm địa điểm
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<SearchPlaceItem[]>([]);
  const [searchError, setSearchError] = useState<string>("");

  const [locatingGPS, setLocatingGPS] = useState<boolean>(false);
  const [isResolvingAddress, setIsResolvingAddress] = useState<boolean>(false);
  const [addressLookupError, setAddressLookupError] = useState<boolean>(false);
  const addressLookupRequestRef = useRef(0);

  const resolveSelectedAddress = useCallback(async (lat: number, lng: number) => {
    if (disableExternalGeocoding) return;
    const requestId = ++addressLookupRequestRef.current;
    setDetectedAddress("");
    setAddressLookupError(false);
    setIsResolvingAddress(true);

    try {
      // The public Photon instance does not support `vi`; omitting `lang`
      // lets it return the local name for Vietnamese locations.
      const address = await reverseGeocodeCoordinates(lng, lat);
      if (requestId !== addressLookupRequestRef.current) return;
      if (!address) {
        setAddressLookupError(true);
        return;
      }
      setDetectedAddress(address);
    } catch {
      if (requestId === addressLookupRequestRef.current) setAddressLookupError(true);
    } finally {
      if (requestId === addressLookupRequestRef.current) setIsResolvingAddress(false);
    }
  }, [disableExternalGeocoding]);

  useEffect(() => () => {
    searchAbortRef.current?.abort();
    addressLookupRequestRef.current += 1;
    selectionGeneration.current += 1;
  }, []);

  useEffect(() => {
    if (disableExternalGeocoding) {
      addressLookupRequestRef.current += 1;
      return;
    }
    if (!visible || !initialCoordinates) {
      addressLookupRequestRef.current += 1;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsResolvingAddress(false);
      setDetectedAddress("");
      setAddressLookupError(false);
      return;
    }
    if (!initialDetectedAddress) void resolveSelectedAddress(initialCoordinates[1], initialCoordinates[0]);
  }, [visible, initialCoordinates, initialDetectedAddress, resolveSelectedAddress, disableExternalGeocoding]);

  // Xử lý message từ Leaflet Map trong WebView
  const handleWebViewMessage = (message: string) => {
    try {
      const data = JSON.parse(message);
      if (data.type === "MAP_READY") {
        if (isLocationSelected) webViewRef.current?.center(latitude, longitude);
      } else if (data.type === "LOCATION_CHANGED") {
        const newLat = parseFloat(data.latitude);
        const newLng = parseFloat(data.longitude);
        if (Number.isFinite(newLat) && Number.isFinite(newLng) && Math.abs(newLat) <= 90 && Math.abs(newLng) <= 180) {
          selectionGeneration.current += 1;
          setLatitude(newLat);
          setLongitude(newLng);
          setIsLocationSelected(true);
          setCoordinateError(undefined);
          if (!disableExternalGeocoding) void resolveSelectedAddress(newLat, newLng);
        }
      }
    } catch {
      // Bỏ qua lỗi parse
    }
  };

  // Xử lý tìm kiếm địa chỉ bằng Photon API (kèm fallback Nominatim & geocode thiết bị)
  const handleSearch = async () => {
    if (disableExternalGeocoding) return;
    const q = searchQuery.trim();
    if (!q) return;

    Keyboard.dismiss();
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setIsSearching(true);
    setSearchError("");
    setSearchResults([]);

    const searchWithPhoton = async (): Promise<SearchPlaceItem[]> => {
      // Public Photon instance rejects `lang=vi` with HTTP 400; omit `lang` and bound to Vietnam via `bbox`.
      const params = new URLSearchParams({
        q,
        limit: "8",
        bbox: "102.1,8.1,109.5,23.5",
        lat: String(latitude),
        lon: String(longitude),
        location_bias_scale: "0.2",
      });
      const response = await fetch(
        `https://photon.komoot.io/api/?${params.toString()}`,
        { signal: controller.signal },
      );
      if (!response.ok) throw new Error(`Photon HTTP ${response.status}`);
      const data = await response.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      return features.flatMap((feature: any, idx: number) => {
        const coordinates = feature?.geometry?.coordinates;
        const properties = feature?.properties as PhotonPlaceProperties | undefined;
        if (
          !Array.isArray(coordinates) ||
          !Number.isFinite(coordinates[0]) ||
          !Number.isFinite(coordinates[1]) ||
          !properties
        ) return [];
        const { name, fullAddress } = formatPhotonProperties(properties);
        return [{
          id: `photon_${idx}_${coordinates.join("_")}`,
          name,
          fullAddress,
          coordinates: [coordinates[0], coordinates[1]],
        }];
      });
    };

    const searchWithNominatim = async (): Promise<SearchPlaceItem[]> => {
      const params = new URLSearchParams({
        q,
        format: "jsonv2",
        countrycodes: "vn",
        limit: "8",
        addressdetails: "1",
      });
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        {
          signal: controller.signal,
          headers: {
            Accept: "application/json",
            "Accept-Language": "vi,en;q=0.8",
            "User-Agent": "RelivaMobile/1.0",
          },
        },
      );
      if (!response.ok) throw new Error(`Nominatim HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data)) return [];
      return data.flatMap((entry: any, idx: number) => {
        const lng = Number(entry?.lon);
        const lat = Number(entry?.lat);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return [];
        const displayName = String(entry?.display_name || "").trim();
        const shortName = String(entry?.name || displayName.split(",")[0] || q).trim();
        return [{
          id: `nom_${idx}_${lng}_${lat}`,
          name: shortName,
          fullAddress: displayName || shortName,
          coordinates: [lng, lat],
        }];
      });
    };

    const searchWithDevice = async (): Promise<SearchPlaceItem[]> => {
      if (Platform.OS === "web") return [];
      const results = await Location.geocodeAsync(`${q}, Việt Nam`);
      return results.slice(0, 5).flatMap((item, idx) => {
        if (!Number.isFinite(item.longitude) || !Number.isFinite(item.latitude)) return [];
        return [{
          id: `device_${idx}_${item.longitude}_${item.latitude}`,
          name: q,
          fullAddress: q,
          coordinates: [item.longitude, item.latitude],
        }];
      });
    };

    try {
      let items: SearchPlaceItem[] = [];
      let hadNetworkSuccess = false;

      try {
        items = await searchWithPhoton();
        hadNetworkSuccess = true;
      } catch {
        // Fallback to Nominatim below
      }

      if (!controller.signal.aborted && items.length === 0) {
        try {
          items = await searchWithNominatim();
          hadNetworkSuccess = true;
        } catch {
          // Fallback to device geocoder below
        }
      }

      if (!controller.signal.aborted && items.length === 0) {
        try {
          items = await searchWithDevice();
          if (items.length > 0) hadNetworkSuccess = true;
        } catch {
          // Handled below
        }
      }

      if (controller.signal.aborted) return;

      if (items.length > 0) {
        setSearchResults(items);
      } else if (hadNetworkSuccess) {
        setSearchError(
          "Không tìm thấy địa điểm phù hợp. Bạn có thể nhập thêm quận/huyện hoặc chạm trực tiếp trên bản đồ.",
        );
      } else {
        setSearchError(
          "Lỗi tra cứu địa điểm. Vui lòng kiểm tra mạng hoặc chạm trực tiếp trên bản đồ.",
        );
      }
    } catch {
      if (controller.signal.aborted) return;
      setSearchError(
        "Lỗi tra cứu địa điểm. Vui lòng kiểm tra mạng hoặc chạm trực tiếp trên bản đồ.",
      );
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setIsSearching(false);
      }
    }
  };

  // Chọn địa điểm từ danh sách gợi ý
  const handleSelectSearchResult = (item: SearchPlaceItem) => {
    selectionGeneration.current += 1;
    const [newLng, newLat] = item.coordinates;
    addressLookupRequestRef.current += 1;
    setIsResolvingAddress(false);
    setAddressLookupError(false);
    setLongitude(newLng);
    setLatitude(newLat);
    setDetectedAddress(item.fullAddress);
    setIsLocationSelected(true);
    setCoordinateError(undefined);
    setSearchResults([]);
    setSearchQuery(item.name);

    // Tự động điền vào ghi chú nếu người dùng chưa viết gì
    if (!manualAddressNote?.trim()) {
      setManualAddressNote(null);
    }
    webViewRef.current?.center(newLat, newLng);
  };

  // Lấy vị trí GPS hiện tại của thiết bị
  const handleFetchCurrentGPS = async () => {
    const request = ++selectionGeneration.current;
    setLocatingGPS(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (request !== selectionGeneration.current) return;
      if (status !== "granted") {
        Alert.alert(
          "Chưa cấp quyền vị trí",
          "Vui lòng cấp quyền truy cập vị trí cho ứng dụng để lấy tọa độ GPS tự động.",
        );
        return;
      }

      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      const newLat = current.coords.latitude;
      const newLng = current.coords.longitude;
      if (request !== selectionGeneration.current) return;
      setLatitude(newLat);
      setLongitude(newLng);
      setIsLocationSelected(true);
      setCoordinateError(undefined);
      if (!disableExternalGeocoding) void resolveSelectedAddress(newLat, newLng);
      webViewRef.current?.center(newLat, newLng);

    } catch {
      if (request === selectionGeneration.current) Alert.alert(
        "Không thể lấy GPS",
        "Vui lòng kiểm tra dịch vụ định vị trên thiết bị.",
      );
    } finally {
      setLocatingGPS(false);
    }
  };

  // Xác nhận vị trí
  const handleConfirm = () => {
    if (!isLocationSelected || !Number.isFinite(longitude) || !Number.isFinite(latitude)) {
      setCoordinateError("Hãy chạm lên bản đồ hoặc dùng GPS để chọn vị trí.");
      return;
    }
    setCoordinateError(undefined);
    onConfirm(
      [longitude, latitude],
      addressNote.trim() || undefined,
      detectedAddress || undefined,
    );
    onClose();
  };

  const initialMapLat = initialCoordinates ? initialCoordinates[1] : DEFAULT_LATITUDE;
  const initialMapLng = initialCoordinates ? initialCoordinates[0] : DEFAULT_LONGITUDE;

  // Mã nguồn HTML Leaflet nhúng trong WebView (đồng bộ lớp thời tiết với bản web: Mưa, Mây vệ tinh, Gió, Nhiệt độ)
  const leafletHtml = useMemo(() => `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
        <style>
          html, body, #map {
            width: 100%;
            height: 100%;
            margin: 0;
            padding: 0;
            background-color: #f1f5f9;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          }
          html, body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
          input, textarea { -webkit-user-select: text; user-select: text; }
          .custom-pin {
            width: 34px;
            height: 34px;
            background: #DC2626;
            border-radius: 50% 50% 50% 0;
            transform: rotate(-45deg);
            border: 3px solid #FFFFFF;
            box-shadow: 0 4px 10px rgba(220, 38, 38, 0.45);
            margin-top: -30px;
            margin-left: -17px;
          }
          .custom-pin::after {
            content: '';
            width: 12px;
            height: 12px;
            margin: 8px 0 0 8px;
            background: #FFFFFF;
            position: absolute;
            border-radius: 50%;
          }
          .weather-control {
            border: 0;
            background: transparent;
            box-shadow: none;
            max-width: calc(100vw - 64px);
          }
          .weather-bar {
            display: flex;
            flex-wrap: wrap;
            justify-content: flex-end;
            gap: 5px;
          }
          .weather-chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 5px 9px;
            border: 1px solid #cbd5e1;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.96);
            color: #334155;
            font-size: 11.5px;
            font-weight: 700;
            box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
          }
          .weather-chip.active {
            border-color: #1d6fd6;
            background: #1d6fd6;
            color: #ffffff;
          }
          .weather-chip .chip-state {
            font-size: 10px;
            opacity: 0.9;
          }
          .weather-panel {
            display: grid;
            gap: 5px;
            min-width: 190px;
            max-width: 235px;
            margin-top: 6px;
            margin-left: auto;
            padding: 6px 9px;
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.94);
            color: #334155;
            font-size: 10.5px;
            line-height: 14px;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.14);
          }
          .weather-panel:empty {
            display: none;
          }
          .legend-block {
            display: grid;
            gap: 2px;
          }
          .legend-ramp {
            height: 7px;
            border-radius: 4px;
          }
          .legend-labels {
            display: flex;
            justify-content: space-between;
            gap: 6px;
            color: #475569;
          }
          .weather-status {
            color: #475569;
          }
          .weather-label-icon {
            background: transparent;
            border: 0;
          }
          .weather-label {
            display: inline-block;
            padding: 1px 5px;
            border-radius: 999px;
            background: rgba(15, 23, 42, 0.78);
            color: #ffffff;
            font-size: 11px;
            font-weight: 700;
            line-height: 16px;
            white-space: nowrap;
            box-shadow: 0 1px 3px rgba(0,0,0,0.28);
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          var map = L.map('map', {
            zoomControl: true,
            attributionControl: true
          }).setView([${initialMapLat}, ${initialMapLng}], 15);

          L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors'
          }).addTo(map);

          function ensurePane(name, zIndex) {
            var pane = map.getPane(name);
            if (!pane) pane = map.createPane(name);
            pane.style.zIndex = String(zIndex);
            pane.style.pointerEvents = 'none';
            return pane;
          }

          var TEMP_STOPS = [
            [-10, [120, 60, 200]], [0, [60, 100, 220]], [10, [40, 170, 225]], [18, [60, 190, 120]],
            [24, [190, 215, 70]], [28, [250, 205, 50]], [32, [250, 150, 40]], [36, [225, 70, 40]], [42, [150, 25, 60]]
          ];
          var WIND_STOPS = [
            [0, [50, 80, 175]], [8, [45, 130, 200]], [18, [50, 170, 150]], [30, [110, 190, 80]],
            [45, [225, 200, 60]], [60, [240, 130, 45]], [80, [215, 50, 60]], [110, [170, 40, 150]]
          ];
          var TEMP_RANGE = [-10, 42];
          var WIND_RANGE = [0, 110];
          var GRID_COLS = 8;
          var GRID_ROWS = 6;
          var MIN_GRID_ZOOM = 4;
          var GRID_TTL_MS = 10 * 60 * 1000;
          var CELL = 6;

          function buildLut(stops, range) {
            var min = range[0], max = range[1];
            var lut = new Uint8ClampedArray(256 * 3);
            for (var i = 0; i < 256; i++) {
              var v = min + (i / 255) * (max - min);
              var k = 0;
              while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
              var v0 = stops[k][0], c0 = stops[k][1];
              var v1 = stops[k + 1][0], c1 = stops[k + 1][1];
              var t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
              for (var c = 0; c < 3; c++) lut[i * 3 + c] = c0[c] + (c1[c] - c0[c]) * t;
            }
            return lut;
          }
          var LUTS = { temp: buildLut(TEMP_STOPS, TEMP_RANGE), wind: buildLut(WIND_STOPS, WIND_RANGE) };

          function rampCss(stops) {
            var min = stops[0][0], max = stops[stops.length - 1][0];
            return 'linear-gradient(90deg, ' + stops.map(function(s) {
              var pct = (((s[0] - min) / (max - min)) * 100).toFixed(0);
              return 'rgb(' + s[1][0] + ',' + s[1][1] + ',' + s[1][2] + ') ' + pct + '%';
            }).join(', ') + ')';
          }

          function frac(arr, v) {
            var last = arr.length - 1;
            if (v <= arr[0]) return 0;
            if (v >= arr[last]) return last;
            var i = 0;
            while (i < last - 1 && v > arr[i + 1]) i++;
            return i + (v - arr[i]) / (arr[i + 1] - arr[i]);
          }

          function WeatherField(mapInst, pane) {
            this.map = mapInst;
            this.colour = document.createElement('canvas');
            this.trail = document.createElement('canvas');
            this.low = document.createElement('canvas');
            this.grid = null;
            this.mode = 'wind';
            this.cols = 0;
            this.rowsN = 0;
            this.U = new Float32Array(0);
            this.V = new Float32Array(0);
            this.particles = [];
            this.raf = 0;
            this.alive = true;
            var self = this;
            [this.colour, this.trail].forEach(function(c) {
              c.style.position = 'absolute';
              c.style.left = '0';
              c.style.top = '0';
              c.style.pointerEvents = 'none';
              pane.appendChild(c);
            });
            this.colour.style.opacity = '0.58';
            this.trail.style.opacity = '0.88';
            this._onRefresh = function() { self.refresh(); };
            this._onHide = function() {
              self.colour.style.visibility = 'hidden';
              self.trail.style.visibility = 'hidden';
            };
            mapInst.on('moveend zoomend resize', this._onRefresh);
            mapInst.on('zoomstart', this._onHide);
          }
          WeatherField.prototype.setData = function(grid, mode) {
            this.grid = grid;
            this.mode = mode;
            this.refresh();
          };
          WeatherField.prototype.destroy = function() {
            this.alive = false;
            cancelAnimationFrame(this.raf);
            this.map.off('moveend zoomend resize', this._onRefresh);
            this.map.off('zoomstart', this._onHide);
            this.colour.remove();
            this.trail.remove();
          };
          WeatherField.prototype.refresh = function() {
            if (!this.alive) return;
            cancelAnimationFrame(this.raf);
            var size = this.map.getSize();
            var origin = this.map.containerPointToLayerPoint([0, 0]);
            [this.colour, this.trail].forEach(function(c) {
              c.width = size.x;
              c.height = size.y;
              c.style.visibility = 'visible';
              L.DomUtil.setPosition(c, origin);
            });
            var ctx = this.colour.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, size.x, size.y);
            var tctx = this.trail.getContext('2d');
            if (tctx) tctx.clearRect(0, 0, size.x, size.y);
            if (!this.grid) return;

            var lats = this.grid.lats, lons = this.grid.lons, rows = this.grid.rows;
            this.cols = Math.ceil(size.x / CELL);
            this.rowsN = Math.ceil(size.y / CELL);
            this.low.width = this.cols;
            this.low.height = this.rowsN;
            var lctx = this.low.getContext('2d');
            if (!lctx) return;
            var image = lctx.createImageData(this.cols, this.rowsN);
            this.U = new Float32Array(this.cols * this.rowsN);
            this.V = new Float32Array(this.cols * this.rowsN);
            var lut = LUTS[this.mode];
            var range = this.mode === 'temp' ? TEMP_RANGE : WIND_RANGE;
            var min = range[0], max = range[1];
            var maxR = rows.length - 1;
            var maxC = lons.length - 1;

            for (var j = 0; j < this.rowsN; j++) {
              for (var i = 0; i < this.cols; i++) {
                var ll = this.map.containerPointToLatLng([i * CELL + CELL / 2, j * CELL + CELL / 2]);
                var fr = frac(lats, ll.lat);
                var fc = frac(lons, ll.lng);
                var r0 = Math.min(Math.floor(fr), maxR - 1);
                var c0 = Math.min(Math.floor(fc), maxC - 1);
                var tr = fr - r0;
                var tc = fc - c0;
                var a = rows[r0][c0], b = rows[r0][c0 + 1], c = rows[r0 + 1][c0], d = rows[r0 + 1][c0 + 1];
                var u = (a.u * (1 - tc) + b.u * tc) * (1 - tr) + (c.u * (1 - tc) + d.u * tc) * tr;
                var v = (a.v * (1 - tc) + b.v * tc) * (1 - tr) + (c.v * (1 - tc) + d.v * tc) * tr;
                var tempVal = (a.temp * (1 - tc) + b.temp * tc) * (1 - tr) + (c.temp * (1 - tc) + d.temp * tc) * tr;
                var value = this.mode === 'temp' ? tempVal : Math.hypot(u, v);
                var idx = Math.round(Math.min(1, Math.max(0, (value - min) / (max - min))) * 255) * 3;
                var o = (j * this.cols + i) * 4;
                image.data[o] = lut[idx];
                image.data[o + 1] = lut[idx + 1];
                image.data[o + 2] = lut[idx + 2];
                image.data[o + 3] = 255;
                this.U[j * this.cols + i] = u;
                this.V[j * this.cols + i] = v;
              }
            }
            lctx.putImageData(image, 0, 0);
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(this.low, 0, 0, size.x, size.y);
            if (this.mode === 'wind') this.startParticles(size.x, size.y);
          };
          WeatherField.prototype.startParticles = function(w, h) {
            var count = Math.min(700, Math.round((w * h) / 680));
            this.particles = [];
            for (var k = 0; k < count; k++) {
              this.particles.push({ x: Math.random() * w, y: Math.random() * h, age: Math.floor(Math.random() * 80) });
            }
            var ctx = this.trail.getContext('2d');
            if (!ctx) return;
            var self = this;
            function step() {
              if (!self.alive) return;
              ctx.globalCompositeOperation = 'destination-out';
              ctx.fillStyle = 'rgba(0,0,0,0.09)';
              ctx.fillRect(0, 0, w, h);
              ctx.globalCompositeOperation = 'source-over';
              ctx.strokeStyle = 'rgba(255,255,255,0.85)';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              for (var i = 0; i < self.particles.length; i++) {
                var p = self.particles[i];
                var ci = Math.floor(p.x / CELL);
                var cj = Math.floor(p.y / CELL);
                if (p.age > 90 || ci < 0 || cj < 0 || ci >= self.cols || cj >= self.rowsN) {
                  p.x = Math.random() * w; p.y = Math.random() * h; p.age = 0;
                  continue;
                }
                var u = self.U[cj * self.cols + ci];
                var v = self.V[cj * self.cols + ci];
                var nx = p.x + u * 0.07;
                var ny = p.y - v * 0.07;
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(nx, ny);
                p.x = nx; p.y = ny; p.age += 1;
              }
              ctx.stroke();
              self.raf = requestAnimationFrame(step);
            }
            this.raf = requestAnimationFrame(step);
          };

          var activeLayers = { rain: true, cloud: false, wind: false, temp: false };
          var layerStatus = { rain: 'idle', cloud: 'idle', wind: 'idle', temp: 'idle' };
          var rainReadyText = '';
          var rainLayer = null, rainController = null, rainRequestId = 0;
          var cloudLayer = null;
          var fieldInstance = null, tempLabelGroup = null, gridCache = {}, gridController = null, gridTimer = null, latestGrid = null, zoomTooFar = false;
          var chipEls = {};
          var panelEl = null;

          var weatherChipsControl = L.control({ position: 'topright' });
          weatherChipsControl.onAdd = function() {
            var container = L.DomUtil.create('div', 'weather-control leaflet-control');
            container.innerHTML =
              '<div class="weather-bar" role="group" aria-label="Chọn lớp thời tiết">' +
                '<button type="button" class="weather-chip active" data-layer="rain">🌧 Mưa<span class="chip-state"></span></button>' +
                '<button type="button" class="weather-chip" data-layer="cloud">☁️ Mây<span class="chip-state"></span></button>' +
                '<button type="button" class="weather-chip" data-layer="wind">💨 Gió<span class="chip-state"></span></button>' +
                '<button type="button" class="weather-chip" data-layer="temp">🌡 Nhiệt độ<span class="chip-state"></span></button>' +
              '</div>';
            container.querySelectorAll('.weather-chip').forEach(function(btn) {
              var key = btn.getAttribute('data-layer');
              chipEls[key] = btn;
              btn.addEventListener('click', function() { toggleLayer(key); });
            });
            L.DomEvent.disableClickPropagation(container);
            L.DomEvent.disableScrollPropagation(container);
            return container;
          };
          weatherChipsControl.addTo(map);

          var weatherPanelControl = L.control({ position: 'bottomleft' });
          weatherPanelControl.onAdd = function() {
            var container = L.DomUtil.create('div', 'weather-control leaflet-control');
            container.style.marginBottom = '10px';
            container.style.marginLeft = '8px';
            container.style.maxWidth = '210px';
            container.innerHTML = '<div class="weather-panel" style="margin-top:0;"></div>';
            panelEl = container.querySelector('.weather-panel');
            L.DomEvent.disableClickPropagation(container);
            L.DomEvent.disableScrollPropagation(container);
            return container;
          };
          weatherPanelControl.addTo(map);

          function renderWeatherUi() {
            ['rain', 'cloud', 'wind', 'temp'].forEach(function(key) {
              var btn = chipEls[key];
              if (!btn) return;
              btn.classList.toggle('active', activeLayers[key]);
              btn.setAttribute('aria-pressed', String(activeLayers[key]));
              var stateEl = btn.querySelector('.chip-state');
              if (stateEl) {
                if (!activeLayers[key]) stateEl.textContent = '';
                else if (layerStatus[key] === 'loading') stateEl.textContent = ' …';
                else if (layerStatus[key] === 'error') stateEl.textContent = ' !';
                else stateEl.textContent = '';
              }
            });
            if (!panelEl) return;
            var html = '';
            if (activeLayers.rain) {
              html += '<div class="legend-block">' +
                '<div class="legend-ramp" style="background:linear-gradient(90deg,#88ddee,#00a3e0,#005588,#ffee00,#ffaa00,#ff4400)"></div>' +
                '<div class="legend-labels"><span>Mưa nhẹ</span><span>Mưa lớn</span></div>' +
                (layerStatus.rain === 'loading' ? '<div class="weather-status">Đang tải radar mưa…</div>' :
                  layerStatus.rain === 'error' ? '<div class="weather-status">Chưa tải được radar mưa.</div>' :
                  rainReadyText ? '<div class="weather-status">' + rainReadyText + '</div>' : '') +
              '</div>';
            }
            if (activeLayers.cloud) {
              html += '<div class="weather-status">' +
                (layerStatus.cloud === 'loading' ? 'Đang tải ảnh mây vệ tinh…' :
                  layerStatus.cloud === 'error' ? 'Chưa tải được ảnh mây vệ tinh.' :
                  'Ảnh mây vệ tinh Himawari-9 (NASA GIBS).') +
              '</div>';
            }
            var mode = activeLayers.wind ? 'wind' : activeLayers.temp ? 'temp' : null;
            if (mode) {
              if (zoomTooFar) {
                html += '<div class="weather-status">Phóng to bản đồ để xem ' + (mode === 'wind' ? 'gió' : 'nhiệt độ') + '.</div>';
              } else {
                html += '<div class="legend-block">' +
                  '<div class="legend-ramp" style="background:' + rampCss(mode === 'wind' ? WIND_STOPS : TEMP_STOPS) + '"></div>' +
                  '<div class="legend-labels"><span>' + (mode === 'wind' ? '0 km/h' : '-10 °C') + '</span><span>' + (mode === 'wind' ? 'Gió mạnh 60+ km/h' : '42 °C') + '</span></div>' +
                  (layerStatus[mode] === 'loading' ? '<div class="weather-status">Đang tải dữ liệu ' + (mode === 'wind' ? 'gió' : 'nhiệt độ') + '…</div>' :
                    layerStatus[mode] === 'error' ? '<div class="weather-status">Chưa tải được dữ liệu ' + (mode === 'wind' ? 'gió' : 'nhiệt độ') + '.</div>' : '') +
                '</div>';
              }
            }
            panelEl.innerHTML = html;
          }

          async function loadRainRadar() {
            var requestId = ++rainRequestId;
            if (rainController) rainController.abort();
            var controller = new AbortController();
            rainController = controller;
            layerStatus.rain = 'loading';
            rainReadyText = '';
            renderWeatherUi();
            try {
              var response = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: controller.signal });
              if (!response.ok) throw new Error('radar');
              var body = await response.json();
              var frames = body && body.radar && body.radar.past;
              var frame = frames && frames.length ? frames[frames.length - 1] : null;
              if (!body.host || !frame || !frame.path) throw new Error('radar');
              if (controller.signal.aborted || requestId !== rainRequestId || !activeLayers.rain) return;
              ensurePane('weather-rain', 350);
              if (rainLayer) rainLayer.remove();
              var layer = L.tileLayer(body.host + frame.path + '/256/{z}/{x}/{y}/2/1_1.png', {
                pane: 'weather-rain', opacity: 0.65, maxNativeZoom: 7, maxZoom: 19,
                attribution: 'Radar mưa: RainViewer.com'
              });
              rainLayer = layer;
              var frameTime = Number.isFinite(frame.time)
                ? new Date(frame.time * 1000).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                : null;
              rainReadyText = frameTime ? ('Khung radar: ' + frameTime) : '';
              layer.on('load', function() {
                if (rainLayer === layer && activeLayers.rain) { layerStatus.rain = 'ready'; renderWeatherUi(); }
              });
              layer.on('tileload', function() {
                if (rainLayer === layer && activeLayers.rain && layerStatus.rain !== 'ready') { layerStatus.rain = 'ready'; renderWeatherUi(); }
              });
              layer.addTo(map);
              layerStatus.rain = 'ready';
              renderWeatherUi();
            } catch (err) {
              if (!controller.signal.aborted && requestId === rainRequestId) {
                layerStatus.rain = 'error';
                renderWeatherUi();
              }
            } finally {
              if (rainController === controller) rainController = null;
            }
          }

          function syncCloudLayer() {
            if (cloudLayer) { cloudLayer.remove(); cloudLayer = null; }
            if (!activeLayers.cloud) { layerStatus.cloud = 'idle'; renderWeatherUi(); return; }
            layerStatus.cloud = 'loading';
            renderWeatherUi();
            ensurePane('weather-cloud', 340);
            var failures = 0;
            var layer = L.tileLayer(
              'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
              { pane: 'weather-cloud', opacity: 0.6, maxNativeZoom: 6, maxZoom: 19, attribution: 'Mây vệ tinh: NASA GIBS / JMA Himawari-9' }
            );
            cloudLayer = layer;
            layer.on('load', function() {
              if (cloudLayer === layer && activeLayers.cloud) { layerStatus.cloud = 'ready'; renderWeatherUi(); }
            });
            layer.on('tileload', function() {
              if (cloudLayer === layer && activeLayers.cloud && layerStatus.cloud !== 'ready') { layerStatus.cloud = 'ready'; renderWeatherUi(); }
            });
            layer.on('tileerror', function() {
              failures += 1;
              if (failures > 6 && cloudLayer === layer && activeLayers.cloud) { layerStatus.cloud = 'error'; renderWeatherUi(); }
            });
            layer.addTo(map);
          }

          function clearFieldLayers() {
            if (fieldInstance) { fieldInstance.destroy(); fieldInstance = null; }
            if (tempLabelGroup) { tempLabelGroup.remove(); tempLabelGroup = null; }
          }

          function renderFieldLayers() {
            var mode = activeLayers.wind ? 'wind' : activeLayers.temp ? 'temp' : null;
            clearFieldLayers();
            if (!mode || zoomTooFar || !latestGrid) return;
            fieldInstance = new WeatherField(map, ensurePane('weather-field', 345));
            fieldInstance.setData(latestGrid, mode);
            if (mode === 'temp') {
              ensurePane('weather-marks', 380);
              tempLabelGroup = L.layerGroup();
              latestGrid.rows.forEach(function(row, r) {
                row.forEach(function(p, c) {
                  if (r % 2 === 0 && c % 2 === 0) {
                    tempLabelGroup.addLayer(L.marker([latestGrid.lats[r], latestGrid.lons[c]], {
                      pane: 'weather-marks',
                      icon: L.divIcon({
                        className: 'weather-label-icon',
                        iconSize: [40, 20],
                        iconAnchor: [20, 10],
                        html: '<span class="weather-label">' + Math.round(p.temp) + '°</span>'
                      }),
                      interactive: false,
                      keyboard: false
                    }));
                  }
                });
              });
              tempLabelGroup.addTo(map);
            }
          }

          async function loadWeatherGrid() {
            var mode = activeLayers.wind ? 'wind' : activeLayers.temp ? 'temp' : null;
            if (!mode) return;
            if (map.getZoom() < MIN_GRID_ZOOM) {
              zoomTooFar = true;
              clearFieldLayers();
              renderWeatherUi();
              return;
            }
            zoomTooFar = false;
            var b = map.getBounds();
            var south = Math.max(b.getSouth(), -80), north = Math.min(b.getNorth(), 80);
            var west = Math.max(b.getWest(), -180), east = Math.min(b.getEast(), 180);
            var lats = [], lons = [];
            for (var r = 0; r < GRID_ROWS; r++) lats.push(Math.round((south + ((r + 0.5) / GRID_ROWS) * (north - south)) * 100) / 100);
            for (var c = 0; c < GRID_COLS; c++) lons.push(Math.round((west + ((c + 0.5) / GRID_COLS) * (east - west)) * 100) / 100);
            var cacheKey = lats[0] + '|' + lats[lats.length - 1] + '|' + lons[0] + '|' + lons[lons.length - 1];
            var hit = gridCache[cacheKey];
            if (hit && Date.now() - hit.at < GRID_TTL_MS) {
              latestGrid = hit.grid;
              layerStatus[mode] = 'ready';
              renderFieldLayers();
              renderWeatherUi();
              return;
            }
            if (gridController) gridController.abort();
            var controller = new AbortController();
            gridController = controller;
            layerStatus[mode] = 'loading';
            renderWeatherUi();
            try {
              var latList = [], lonList = [];
              for (var rr = 0; rr < lats.length; rr++) {
                for (var cc = 0; cc < lons.length; cc++) {
                  latList.push(lats[rr]);
                  lonList.push(lons[cc]);
                }
              }
              var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + latList.join(',') +
                '&longitude=' + lonList.join(',') +
                '&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl&wind_speed_unit=kmh&timezone=GMT';
              var resp = await fetch(url, { signal: controller.signal });
              if (!resp.ok) throw new Error('grid');
              var body = await resp.json();
              var list = Array.isArray(body) ? body : [body];
              if (list.length !== latList.length) throw new Error('grid');
              var rows = [];
              for (var i = 0; i < lats.length; i++) rows.push([]);
              list.forEach(function(item, idx) {
                var cur = item && item.current;
                if (!cur) throw new Error('grid');
                var rad = (cur.wind_direction_10m * Math.PI) / 180;
                rows[Math.floor(idx / GRID_COLS)].push({
                  temp: cur.temperature_2m,
                  wind: cur.wind_speed_10m,
                  gust: cur.wind_gusts_10m,
                  pressure: cur.pressure_msl,
                  u: -cur.wind_speed_10m * Math.sin(rad),
                  v: -cur.wind_speed_10m * Math.cos(rad)
                });
              });
              if (controller.signal.aborted) return;
              latestGrid = { lats: lats, lons: lons, rows: rows };
              gridCache[cacheKey] = { at: Date.now(), grid: latestGrid };
              layerStatus[mode] = 'ready';
              renderFieldLayers();
              renderWeatherUi();
            } catch (err) {
              if (!controller.signal.aborted) {
                layerStatus[mode] = 'error';
                renderWeatherUi();
              }
            } finally {
              if (gridController === controller) gridController = null;
            }
          }

          function scheduleGridRefresh() {
            if (!activeLayers.wind && !activeLayers.temp) return;
            clearTimeout(gridTimer);
            gridTimer = setTimeout(function() { void loadWeatherGrid(); }, 650);
          }
          map.on('moveend', scheduleGridRefresh);

          function toggleLayer(key) {
            activeLayers[key] = !activeLayers[key];
            if (activeLayers[key] && key === 'wind') activeLayers.temp = false;
            if (activeLayers[key] && key === 'temp') activeLayers.wind = false;

            if (key === 'rain') {
              if (activeLayers.rain) {
                void loadRainRadar();
              } else {
                rainRequestId += 1;
                if (rainController) rainController.abort();
                rainController = null;
                if (rainLayer) { rainLayer.remove(); rainLayer = null; }
                layerStatus.rain = 'idle';
                rainReadyText = '';
                renderWeatherUi();
              }
              return;
            }
            if (key === 'cloud') {
              syncCloudLayer();
              return;
            }
            if (!activeLayers.wind && !activeLayers.temp) {
              clearTimeout(gridTimer);
              if (gridController) gridController.abort();
              clearFieldLayers();
              layerStatus.wind = 'idle';
              layerStatus.temp = 'idle';
              renderWeatherUi();
              return;
            }
            if (latestGrid && map.getZoom() >= MIN_GRID_ZOOM) {
              renderFieldLayers();
            }
            void loadWeatherGrid();
            renderWeatherUi();
          }

          var pinIcon = L.divIcon({
            className: 'custom-pin-wrap',
            html: '<div class="custom-pin"></div>',
            iconSize: [34, 34],
            iconAnchor: [17, 34]
          });

          var marker = null;

          function placeMarker(lat, lng) {
            if (!marker) {
              marker = L.marker([lat, lng], { icon: pinIcon, draggable: true }).addTo(map);
              marker.on('dragend', function() {
                var pos = marker.getLatLng();
                notifyApp(pos.lat, pos.lng);
              });
            } else {
              marker.setLatLng([lat, lng]);
            }
          }

          function notifyApp(lat, lng) {
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'LOCATION_CHANGED',
                latitude: lat,
                longitude: lng
              }));
            }
          }

          // Chạm vào bất kỳ điểm nào trên bản đồ để di chuyển ghim
          map.on('click', function(e) {
            placeMarker(e.latlng.lat, e.latlng.lng);
            notifyApp(e.latlng.lat, e.latlng.lng);
          });

          // Hàm cập nhật từ React Native
          window.updateMapLocation = function(lat, lng, zoomLevel) {
            placeMarker(lat, lng);
            map.setView([lat, lng], zoomLevel || 16);
          };

          void loadRainRadar();
          renderWeatherUi();

          // Báo cho React Native biết map đã sẵn sàng
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'MAP_READY' }));
          }
        </script>
      </body>
    </html>
  `, [initialMapLat, initialMapLng]);

  // On Android, lay out the dialog edge-to-edge so the keyboard can resize it.
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      statusBarTranslucent={Platform.OS === 'android'}
      navigationBarTranslucent={Platform.OS === 'android'}
      onRequestClose={onClose}
    >
      <SafeAreaProvider style={styles.container}>
        <SafeAreaView style={styles.container} edges={["top", "right", "bottom", "left"]}>
          <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
            keyboardVerticalOffset={0}
          >
        {/* Header Modal */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <MapPin size={22} color={THEME.colors.emergency.main} />
            <Text style={styles.headerTitle}>{title}</Text>
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          scrollEventThrottle={16}
          onScroll={(event) => { scrollOffset.current = event.nativeEvent.contentOffset.y; }}
        >
        {/* Thanh Tìm Kiếm Địa Điểm Thông Minh (Search Bar) */}
        {!disableExternalGeocoding ? <View style={styles.searchSection}>
          <View style={styles.searchBar}>
            <Search size={18} color={THEME.colors.text.muted} />
            <CompactTextInput
              label="Tìm địa điểm"
              containerStyle={{ flex: 1 }}
              outlined={false}
              style={[styles.searchInput, { flex: 0 }]}
              placeholder="Tìm tên đường, xã, phường, địa điểm cứu nạn..."
              placeholderTextColor={THEME.colors.text.muted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                  setSearchError("");
                }}
                style={styles.clearSearchBtn}
              >
                <X size={16} color={THEME.colors.text.muted} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.searchSubmitBtn}
              onPress={handleSearch}
              disabled={isSearching}
              activeOpacity={0.8}
            >
              {isSearching ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.searchSubmitText}>Tìm</Text>
              )}
            </TouchableOpacity>
          </View>

          {/* Danh sách kết quả gợi ý địa điểm (Accordion Dropdown) */}
          {searchResults.length > 0 && (
            <View style={styles.resultsContainer}>
              <View style={styles.resultsHeader}>
                <Text style={styles.resultsHeaderText}>
                  Chọn địa điểm phù hợp:
                </Text>
                <TouchableOpacity onPress={() => setSearchResults([])}>
                  <Text style={styles.resultsCloseText}>Đóng</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                style={styles.resultsList}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                {searchResults.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.resultItem}
                    onPress={() => handleSelectSearchResult(item)}
                    activeOpacity={0.7}
                  >
                    <MapPin
                      size={16}
                      color={THEME.colors.emergency.main}
                      style={{ marginTop: 2 }}
                    />
                    <View style={styles.resultItemTextWrap}>
                      <Text style={styles.resultItemName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.resultItemAddress} numberOfLines={2}>
                        {item.fullAddress}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {searchError ? (
            <Text style={styles.searchErrorText}>{searchError}</Text>
          ) : null}
        </View> : null}

        {/* Khu vực Bản đồ Tương tác Leaflet / OpenStreetMap */}
        <View style={[styles.mapContainer, keyboard.height > 0 && styles.mapWithKeyboard]}>
          <MapFrame
            ref={webViewRef}
            html={leafletHtml}
            title="Bản đồ ghim vị trí"
            style={styles.map}
            onMessage={handleWebViewMessage}
            renderLoading={() => (
              <View style={styles.mapLoading}>
                <ActivityIndicator
                  size="large"
                  color={THEME.colors.emergency.main}
                />
                <Text style={styles.mapLoadingText}>
                  Đang tải bản đồ đường phố...
                </Text>
              </View>
            )}
          />

          {/* Nút bấm nổi lấy GPS tức thì */}
          <TouchableOpacity
            style={styles.fabGps}
            onPress={handleFetchCurrentGPS}
            disabled={locatingGPS}
            activeOpacity={0.85}
          >
            {locatingGPS ? (
              <ActivityIndicator
                size="small"
                color={THEME.colors.primary.main}
              />
            ) : (
              <>
                <Navigation size={18} color={THEME.colors.primary.main} />
                <Text style={styles.fabGpsText}>GPS của tôi</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Khung địa danh người dùng đã chọn từ tìm kiếm */}
        {!disableExternalGeocoding ? <View style={styles.detectedAddressBox}>
          <View style={styles.detectedHeaderRow}>
            <Compass size={16} color={THEME.colors.primary.main} />
            <Text style={styles.detectedTitle}>ĐỊA BÀN CỦA VỊ TRÍ ĐANG GHIM:</Text>
          </View>
          <Text style={styles.detectedContentText}>
            {isResolvingAddress
              ? "Đang tra cứu tên địa bàn..."
              : detectedAddress || (addressLookupError
                ? "Chưa tra được tên địa bàn. Bạn vẫn có thể xác nhận bằng tọa độ đã chọn."
                : "Chạm bản đồ để ghim vị trí và xem tên địa bàn.")}
          </Text>
          {detectedAddress && manualAddressNote !== null ? (
            <TouchableOpacity
              style={styles.useAddressBtn}
              onPress={() => setManualAddressNote(null)}
              activeOpacity={0.75}
            >
              <Text style={styles.useAddressBtnText}>Áp dụng vào ghi chú</Text>
              <ArrowRight size={13} color={THEME.colors.primary.main} />
            </TouchableOpacity>
          ) : null}
        </View> : null}

        {/* Khu vực Ghi chú vị trí (đẩy sát xuống đáy ngay trên thanh nút) */}
        <View style={styles.formContainer}>
          <FormFieldError message={coordinateError} />

          <View style={styles.noteInputGroup}>
            <CompactTextInput
              label="Mô tả vị trí / Ghi chú nhận biết"
              style={styles.input}
              value={addressNote}
              onChangeText={setManualAddressNote}
              placeholder="VD: Cạnh trường tiểu học, nhà cấp 4 mái đỏ ngập sâu..."
              placeholderTextColor={THEME.colors.text.muted}
              multiline={false}
            />
          </View>
        </View>

        </ScrollView>

        {/* Nút Hành Động Ở Đáy */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelBtnText}>Hủy bỏ</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.confirmBtn, !isLocationSelected && styles.confirmBtnDisabled]}
            onPress={handleConfirm}
            disabled={!isLocationSelected}
            activeOpacity={0.85}
          >
            <Check size={18} color="#FFFFFF" />
            <Text style={styles.confirmBtnText}>{confirmButtonText}</Text>
          </TouchableOpacity>
        </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    flexGrow: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: THEME.colors.surface.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: "800",
    color: THEME.colors.text.primary,
    marginLeft: 8,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: THEME.colors.surface.background,
  },
  searchSection: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: THEME.colors.surface.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingLeft: 10,
    paddingRight: 4,
    height: 52,
  },
  searchInput: {
    flex: 1,
    height: "100%",
    paddingHorizontal: 8,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  clearSearchBtn: {
    padding: 6,
  },
  searchSubmitBtn: {
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  searchSubmitText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: THEME.typography.fontSizes.xs,
  },
  searchErrorText: {
    fontSize: 11,
    color: THEME.colors.emergency.main,
    marginTop: 6,
    marginLeft: 4,
  },
  resultsContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    maxHeight: 180,
    overflow: "hidden",
    ...THEME.shadows.md,
  },
  resultsHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: THEME.colors.primary.bg,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.primary.border,
  },
  resultsList: {
    maxHeight: 145,
  },
  resultsHeaderText: {
    fontSize: 11,
    fontWeight: "700",
    color: THEME.colors.primary.dark,
  },
  resultsCloseText: {
    fontSize: 11,
    fontWeight: "600",
    color: THEME.colors.text.secondary,
  },
  resultItem: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    alignItems: "flex-start",
  },
  resultItemTextWrap: {
    marginLeft: 8,
    flex: 1,
  },
  resultItemName: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: "700",
    color: THEME.colors.text.primary,
  },
  resultItemAddress: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  mapContainer: {
    flex: 1,
    minHeight: 340,
    width: "100%",
    position: "relative",
    backgroundColor: "#E2E8F0",
  },
  mapWithKeyboard: {
    minHeight: 160,
  },
  map: {
    width: "100%",
    height: "100%",
    backgroundColor: "#F1F5F9",
  },
  mapLoading: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
  },
  mapLoadingText: {
    marginTop: 8,
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    fontWeight: "600",
  },
  fabGps: {
    position: "absolute",
    right: 14,
    bottom: 14,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    ...THEME.shadows.md,
  },
  fabGpsText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: "700",
    color: THEME.colors.primary.main,
    marginLeft: 6,
  },
  detectedAddressBox: {
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.primary.border,
  },
  detectedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  detectedTitle: {
    fontSize: 10,
    fontWeight: "800",
    color: THEME.colors.primary.dark,
    marginLeft: 6,
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  detectedContentText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: "600",
    color: THEME.colors.text.primary,
    lineHeight: 16,
  },
  useAddressBtn: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    alignSelf: "flex-start",
  },
  useAddressBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: THEME.colors.primary.main,
    marginRight: 4,
  },
  formContainer: {
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: THEME.colors.surface.card,
  },
  coordInputsRow: {
    flexDirection: "row",
    gap: 12,
  },
  coordInputCol: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: "600",
    color: THEME.colors.text.secondary,
    marginBottom: 6,
  },
  input: {
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  noteInputGroup: {
    marginTop: 2,
  },
  footer: {
    flexDirection: "row",
    padding: 14,
    backgroundColor: THEME.colors.surface.card,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  cancelBtnText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: "700",
    color: THEME.colors.text.secondary,
  },
  confirmBtn: {
    flex: 2,
    flexDirection: "row",
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: THEME.colors.emergency.main,
    ...THEME.shadows.sm,
  },
  confirmBtnDisabled: {
    opacity: 0.45,
  },
  confirmBtnText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: "700",
    color: "#FFFFFF",
    marginLeft: 6,
  },
});
