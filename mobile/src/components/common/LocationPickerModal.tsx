import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import * as Location from "expo-location";
import { THEME } from "../../constants/theme";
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

function parseCoordinate(value: string): number | null {
  const normalized = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const coordinate = Number(normalized);
  return Number.isFinite(coordinate) ? coordinate : null;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  visible,
  initialCoordinates,
  initialAddressNote = "",
  title = "Ghim Vị Trí Cứu Nạn",
  confirmButtonText = "Xác nhận vị trí này",
  disableExternalGeocoding = false,
  onClose,
  onConfirm,
}) => {
  const webViewRef = useRef<WebView<object>>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [longitude, setLongitude] = useState<number>(
    initialCoordinates ? initialCoordinates[0] : DEFAULT_LONGITUDE,
  );
  const [latitude, setLatitude] = useState<number>(
    initialCoordinates ? initialCoordinates[1] : DEFAULT_LATITUDE,
  );
  const [lngInput, setLngInput] = useState<string>(
    initialCoordinates
      ? initialCoordinates[0].toFixed(6)
      : DEFAULT_LONGITUDE.toFixed(6),
  );
  const [latInput, setLatInput] = useState<string>(
    initialCoordinates
      ? initialCoordinates[1].toFixed(6)
      : DEFAULT_LATITUDE.toFixed(6),
  );
  const [isLocationSelected, setIsLocationSelected] = useState<boolean>(Boolean(initialCoordinates));
  const [hasManualCoordinates, setHasManualCoordinates] = useState<boolean>(false);
  const [coordinateError, setCoordinateError] = useState<string | undefined>();
  const [addressNote, setAddressNote] = useState<string>(initialAddressNote);
  const [detectedAddress, setDetectedAddress] = useState<string>("");

  // Trạng thái tìm kiếm địa điểm
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<SearchPlaceItem[]>([]);
  const [searchError, setSearchError] = useState<string>("");

  const [locatingGPS, setLocatingGPS] = useState<boolean>(false);
  const [isMapReady, setIsMapReady] = useState<boolean>(false);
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

  // Cập nhật khi mở modal hoặc initialCoordinates thay đổi
  useEffect(() => {
    if (visible) {
      const initLng = initialCoordinates
        ? initialCoordinates[0]
        : DEFAULT_LONGITUDE;
      const initLat = initialCoordinates
        ? initialCoordinates[1]
        : DEFAULT_LATITUDE;
      // The picker keeps its draft pin in local state while the modal is open.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLongitude(initLng);
      setLatitude(initLat);
      setLngInput(initialCoordinates ? initLng.toFixed(6) : "");
      setLatInput(initialCoordinates ? initLat.toFixed(6) : "");
      setIsLocationSelected(Boolean(initialCoordinates));
      setHasManualCoordinates(false);
      setCoordinateError(undefined);
      setAddressNote(initialAddressNote || "");
      setSearchQuery("");
      setSearchResults([]);
      setSearchError("");

    }
  }, [visible, initialCoordinates, initialAddressNote]);

  useEffect(() => {
    if (!visible || !initialCoordinates || !isMapReady || !webViewRef.current) return;
    webViewRef.current.injectJavaScript(`
      if (typeof window.updateMapLocation === 'function') {
        window.updateMapLocation(${initialCoordinates[1]}, ${initialCoordinates[0]}, 16);
      }
      true;
    `);
  }, [visible, initialCoordinates, isMapReady]);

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
    void resolveSelectedAddress(initialCoordinates[1], initialCoordinates[0]);
  }, [visible, initialCoordinates, resolveSelectedAddress, disableExternalGeocoding]);

  // Xử lý message từ Leaflet Map trong WebView
  const handleWebViewMessage = (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === "MAP_READY") {
        setIsMapReady(true);
        if (initialCoordinates) {
          webViewRef.current?.injectJavaScript(`
            if (typeof window.updateMapLocation === 'function') {
              window.updateMapLocation(${latitude}, ${longitude}, 16);
            }
            true;
          `);
        }
      } else if (data.type === "LOCATION_CHANGED") {
        const newLat = parseFloat(data.latitude);
        const newLng = parseFloat(data.longitude);
        if (!isNaN(newLat) && !isNaN(newLng)) {
          setLatitude(newLat);
          setLongitude(newLng);
          setIsLocationSelected(true);
          setLatInput(newLat.toFixed(6));
          setLngInput(newLng.toFixed(6));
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
          fullAddress: `${q} (${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)})`,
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
    const [newLng, newLat] = item.coordinates;
    addressLookupRequestRef.current += 1;
    setIsResolvingAddress(false);
    setAddressLookupError(false);
    setLongitude(newLng);
    setLatitude(newLat);
    setLngInput(newLng.toFixed(6));
    setLatInput(newLat.toFixed(6));
    setDetectedAddress(item.fullAddress);
    setIsLocationSelected(true);
    setSearchResults([]);
    setSearchQuery(item.name);

    // Tự động điền vào ghi chú nếu người dùng chưa viết gì
    if (!addressNote.trim()) {
      setAddressNote(item.fullAddress);
    }

    // Di chuyển bản đồ đến địa điểm người dùng đã chọn.
    webViewRef.current?.injectJavaScript(`
      if (typeof window.updateMapLocation === 'function') {
        window.updateMapLocation(${newLat}, ${newLng}, 16);
      }
      true;
    `);
  };

  // Lấy vị trí GPS hiện tại của thiết bị
  const handleFetchCurrentGPS = async () => {
    setLocatingGPS(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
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
      setLatitude(newLat);
      setLongitude(newLng);
      setIsLocationSelected(true);
      setLatInput(newLat.toFixed(6));
      setLngInput(newLng.toFixed(6));
      if (!disableExternalGeocoding) void resolveSelectedAddress(newLat, newLng);

      // Di chuyển bản đồ tới tọa độ GPS mới
      webViewRef.current?.injectJavaScript(`
        if (typeof window.updateMapLocation === 'function') {
          window.updateMapLocation(${newLat}, ${newLng}, 16);
        }
        true;
      `);
    } catch {
      Alert.alert(
        "Không thể lấy GPS",
        "Vui lòng kiểm tra dịch vụ định vị trên thiết bị.",
      );
    } finally {
      setLocatingGPS(false);
    }
  };

  // Áp dụng tọa độ nhập từ bàn phím
  const handleApplyManualInputs = () => {
    if (!lngInput.trim() || !latInput.trim()) {
      setCoordinateError(undefined);
      return;
    }
    const parsedLng = parseCoordinate(lngInput);
    const parsedLat = parseCoordinate(latInput);
    if (parsedLng === null || parsedLat === null || parsedLng < -180 || parsedLng > 180 || parsedLat < -90 || parsedLat > 90) {
      setCoordinateError("Kinh độ phải từ -180 đến 180 và vĩ độ từ -90 đến 90.");
      return;
    }
    setCoordinateError(undefined);
    setLongitude(parsedLng);
    setLatitude(parsedLat);
    setIsLocationSelected(true);
    if (!disableExternalGeocoding) void resolveSelectedAddress(parsedLat, parsedLng);
    webViewRef.current?.injectJavaScript(`
      if (typeof window.updateMapLocation === 'function') {
        window.updateMapLocation(${parsedLat}, ${parsedLng}, 16);
      }
      true;
    `);
  };

  // Áp dụng địa chỉ nhận diện vào ô ghi chú
  const handleApplyDetectedToNote = () => {
    if (detectedAddress) {
      setAddressNote(detectedAddress);
    }
  };

  // Xác nhận vị trí
  const handleConfirm = () => {
    const parsedLng = parseCoordinate(lngInput);
    const parsedLat = parseCoordinate(latInput);
    if (parsedLng === null || parsedLat === null || parsedLng < -180 || parsedLng > 180 || parsedLat < -90 || parsedLat > 90) {
      setCoordinateError("Nhập kinh độ từ -180 đến 180 và vĩ độ từ -90 đến 90.");
      return;
    }
    if (!isLocationSelected && !hasManualCoordinates) {
      setCoordinateError("Hãy chọn vị trí trên bản đồ hoặc nhập cả kinh độ và vĩ độ.");
      return;
    }
    setCoordinateError(undefined);
    onConfirm(
      [parsedLng, parsedLat],
      addressNote.trim() || undefined,
      detectedAddress || undefined,
    );
    onClose();
  };

  // Mã nguồn HTML Leaflet nhúng trong WebView
  const leafletHtml = `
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
          }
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
          .rain-control {
            border: 0;
            background: transparent;
            box-shadow: none;
          }
          .rain-toggle {
            display: block;
            padding: 7px 12px;
            border: 1px solid #cbd5e1;
            border-radius: 999px;
            background: #ffffff;
            color: #334155;
            font-size: 13px;
            font-weight: 700;
            box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
          }
          .rain-toggle.active {
            border-color: #1d6fd6;
            background: #1d6fd6;
            color: #ffffff;
          }
          .rain-details {
            display: grid;
            gap: 4px;
            min-width: 205px;
            margin-top: 6px;
            padding: 6px 9px;
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.94);
            color: #334155;
            font-size: 11px;
            line-height: 15px;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.14);
          }
          .rain-gradient {
            height: 8px;
            border-radius: 4px;
            background: linear-gradient(90deg, #88ddee, #00a3e0, #005588, #ffee00, #ffaa00, #ff4400);
          }
          .rain-labels {
            display: grid;
            grid-template-columns: repeat(3, auto);
            gap: 2px 8px;
            text-align: center;
          }
          .rain-status:empty {
            display: none;
          }
        </style>
      </head>
      <body>
        <div id="map"></div>
        <script>
          var map = L.map('map', {
            zoomControl: true,
            attributionControl: true
          }).setView([${latitude}, ${longitude}], 15);

          L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors'
          }).addTo(map);

          var rainLayer = null;
          var rainController = null;
          var rainRequestId = 0;
          var rainToggleButton = null;
          var rainStatus = null;
          var rainDetails = null;
          var rainEnabled = true;
          var rainControl = L.control({ position: 'topright' });

          rainControl.onAdd = function() {
            var container = L.DomUtil.create('div', 'rain-control leaflet-control');
            container.innerHTML =
              '<button type="button" class="rain-toggle active" aria-pressed="true">🌧 Lớp mưa</button>' +
              '<div class="rain-details" aria-label="Chú giải cường độ mưa">' +
                '<div>Radar quan trắc gần nhất · cường độ phản hồi</div>' +
                '<div class="rain-gradient" aria-hidden="true"></div>' +
                '<div class="rain-labels"><span>Nhẹ</span><span>Vừa</span><span>Mạnh</span></div>' +
                '<div class="rain-status" role="status" aria-live="polite">Đang tải radar mưa…</div>' +
              '</div>';
            rainToggleButton = container.querySelector('.rain-toggle');
            rainStatus = container.querySelector('.rain-status');
            rainDetails = container.querySelector('.rain-details');
            L.DomEvent.disableClickPropagation(container);
            L.DomEvent.disableScrollPropagation(container);
            rainToggleButton.addEventListener('click', function() {
              setRainEnabled(!rainEnabled);
            });
            return container;
          };
          rainControl.addTo(map);

          function setRainStatus(message) {
            if (rainStatus) rainStatus.textContent = message;
          }

          async function loadRainRadar() {
            var requestId = ++rainRequestId;
            if (rainController) rainController.abort();
            var controller = new AbortController();
            rainController = controller;
            setRainStatus('Đang tải radar mưa…');

            try {
              var response = await fetch('https://api.rainviewer.com/public/weather-maps.json', {
                signal: controller.signal
              });
              if (!response.ok) throw new Error('radar');
              var body = await response.json();
              var frames = body && body.radar && body.radar.past;
              var frame = frames && frames.length ? frames[frames.length - 1] : null;
              if (!body.host || !frame || !frame.path) throw new Error('radar');
              if (controller.signal.aborted || requestId !== rainRequestId || !rainEnabled) return;

              var pane = map.getPane('rain');
              if (!pane) pane = map.createPane('rain');
              pane.style.zIndex = '350';
              pane.style.pointerEvents = 'none';
              if (rainLayer) rainLayer.remove();

              var layer = L.tileLayer(body.host + frame.path + '/256/{z}/{x}/{y}/2/1_1.png', {
                pane: 'rain',
                opacity: 0.65,
                maxNativeZoom: 7,
                maxZoom: 19,
                attribution: '<a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">Radar mưa: RainViewer.com</a>'
              });
              rainLayer = layer;
              var frameTime = Number.isFinite(frame.time)
                ? new Date(frame.time * 1000).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                : null;
              var readyMessage = frameTime
                ? 'Khung radar gần nhất: ' + frameTime + ' (giờ địa phương).'
                : 'Đang hiển thị khung radar quan trắc gần nhất.';
              var tileLoaded = false;
              var tileTimeout = setTimeout(function() {
                if (!tileLoaded && rainLayer === layer && rainEnabled) {
                  setRainStatus('Chưa tải được radar mưa.');
                }
              }, 8000);
              layer.on('tileload', function() {
                tileLoaded = true;
                clearTimeout(tileTimeout);
                if (rainLayer === layer && rainEnabled) setRainStatus(readyMessage);
              });
              layer.on('tileerror', function() {
                if (!tileLoaded && rainLayer === layer && rainEnabled) {
                  clearTimeout(tileTimeout);
                  setRainStatus('Chưa tải được radar mưa.');
                }
              });
              layer.addTo(map);
            } catch (error) {
              if (!controller.signal.aborted && requestId === rainRequestId) {
                setRainStatus('Chưa tải được radar mưa.');
              }
            } finally {
              if (rainController === controller) rainController = null;
            }
          }

          function setRainEnabled(enabled) {
            rainEnabled = Boolean(enabled);
            if (rainToggleButton) {
              rainToggleButton.classList.toggle('active', rainEnabled);
              rainToggleButton.setAttribute('aria-pressed', String(rainEnabled));
            }
            if (rainDetails) rainDetails.style.display = rainEnabled ? 'grid' : 'none';

            if (!rainEnabled) {
              rainRequestId += 1;
              if (rainController) rainController.abort();
              rainController = null;
              if (rainLayer) rainLayer.remove();
              rainLayer = null;
              return;
            }

            void loadRainRadar();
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

          setRainEnabled(true);

          // Báo cho React Native biết map đã sẵn sàng
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'MAP_READY' }));
          }
        </script>
      </body>
    </html>
  `;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaProvider style={styles.container}>
        <SafeAreaView style={styles.container} edges={["top", "right", "bottom", "left"]}>
          <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={0}
          >
        {/* Header Modal */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <MapPin size={22} color={THEME.colors.emergency.main} />
            <Text style={styles.headerTitle}>{title}</Text>
          </View>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <X size={22} color={THEME.colors.text.secondary} />
          </TouchableOpacity>
        </View>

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
        <View style={styles.mapContainer}>
          <WebView<object>
            ref={webViewRef}
            originWhitelist={["*"]}
            source={{ html: leafletHtml }}
            style={styles.map}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            onMessage={handleWebViewMessage}
            startInLoadingState={true}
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
          {detectedAddress ? (
            <TouchableOpacity
              style={styles.useAddressBtn}
              onPress={handleApplyDetectedToNote}
              activeOpacity={0.75}
            >
              <Text style={styles.useAddressBtnText}>Áp dụng vào ghi chú</Text>
              <ArrowRight size={13} color={THEME.colors.primary.main} />
            </TouchableOpacity>
          ) : null}
        </View> : null}

        {/* Khu vực Nhập / Chỉnh sửa Chi tiết Tọa độ */}
        <ScrollView
          style={styles.formContainer}
          keyboardShouldPersistTaps="always"
        >
          <View style={styles.coordInputsRow}>
            <View style={styles.coordInputCol}>
              <CompactTextInput
                label="Kinh độ"
                style={styles.input}
                value={lngInput}
                onChangeText={(value) => {
                  setLngInput(value);
                  setHasManualCoordinates(true);
                  setCoordinateError(undefined);
                }}
                onBlur={handleApplyManualInputs}
                keyboardType="numeric"
                placeholder="106.859509"
                placeholderTextColor={THEME.colors.text.muted}
              />
            </View>
            <View style={styles.coordInputCol}>
              <CompactTextInput
                label="Vĩ độ"
                style={styles.input}
                value={latInput}
                onChangeText={(value) => {
                  setLatInput(value);
                  setHasManualCoordinates(true);
                  setCoordinateError(undefined);
                }}
                onBlur={handleApplyManualInputs}
                keyboardType="numeric"
                placeholder="10.928944"
                placeholderTextColor={THEME.colors.text.muted}
              />
            </View>
          </View>
            <FormFieldError message={coordinateError} />

          <View style={styles.noteInputGroup}>
            <CompactTextInput
              label="Mô tả vị trí / Ghi chú nhận biết"
              style={styles.input}
              value={addressNote}
              onChangeText={setAddressNote}
              placeholder="VD: Cạnh trường tiểu học, nhà cấp 4 mái đỏ ngập sâu..."
              placeholderTextColor={THEME.colors.text.muted}
              multiline={false}
            />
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
    height: 300,
    width: "100%",
    position: "relative",
    backgroundColor: "#E2E8F0",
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
    flex: 1,
    padding: 14,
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
    marginTop: 12,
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
