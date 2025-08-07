let allActivities = [];
let activityLayers = L.layerGroup();
let heatmapLayers = L.layerGroup();
let map;
let activeTypeFilter = 'All';
let activeDateFilter = 'All';

document.addEventListener('DOMContentLoaded', () => {
    const mapElement = document.getElementById('map');
    const authElement = document.getElementById('auth');
    const params = new URLSearchParams(window.location.search);
    const accessToken = params.get('token');

    map = L.map(mapElement).setView([51.505, -0.09], 13);

    // Create a custom pane for the heatmap to control its z-index
    map.createPane('heatmapPane');
    map.getPane('heatmapPane').style.zIndex = 390; // Just below polylines (400)
    map.getPane('heatmapPane').style.pointerEvents = 'none'; // Don't capture mouse events

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    activityLayers.addTo(map);
    heatmapLayers.addTo(map);

    if (accessToken) {
        authElement.style.display = 'none';
        fetchActivities(accessToken);
    } else {
        mapElement.style.display = 'none';
        document.getElementById('filters').style.display = 'none';
    }
});

const formatDistance = (meters) => (meters / 1000).toFixed(2) + ' km';
const formatTime = (seconds) => new Date(seconds * 1000).toISOString().substr(11, 8);
const formatSpeed = (mps) => (mps * 3.6).toFixed(2) + ' km/h';
const formatDateTime = (dateString) => new Date(dateString).toLocaleString();

const activityColors = {
    'Ride': '#FC4C02', 'Run': '#008000', 'Hike': '#8B4513', 'Walk': '#9370DB', 
    'Swim': '#0000FF', 'AlpineSki': '#ADD8E6', 'default': '#333333'
};

async function fetchActivities(token) {
    try {
        const response = await fetch(`/activities?token=${token}`);
        if (!response.ok) throw new Error(`Failed to fetch: ${response.statusText}`);
        allActivities = await response.json();
        
        setupFilters();
        renderActivities();

    } catch (error) {
        console.error('Error:', error);
        alert('Could not load activities.');
    }
}

function setupFilters() {
    const typeContainer = document.getElementById('type-filters');
    const activityTypes = ['All', ...new Set(allActivities.map(a => a.type))];
    typeContainer.innerHTML = `<strong>Type:</strong> ` + activityTypes.map(type => 
        `<button class="filter-btn" data-type="${type}">${type}</button>`
    ).join('');

    const typeButtons = typeContainer.querySelectorAll('.filter-btn');
    typeButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            typeButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeTypeFilter = btn.dataset.type;
            renderActivities();
        });
    });
    typeContainer.querySelector('[data-type="All"]').classList.add('active');

    const dateContainer = document.getElementById('date-filters');
    const years = ['All', ...new Set(allActivities.map(a => new Date(a.start_date).getFullYear()))].sort((a,b) => b-a);
    dateContainer.innerHTML = `<strong>Year:</strong> ` + years.map(year => 
        `<button class="filter-btn" data-year="${year}">${year}</button>`
    ).join('');

    const dateButtons = dateContainer.querySelectorAll('.filter-btn');
    dateButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            dateButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeDateFilter = btn.dataset.year;
            renderActivities();
        });
    });
    dateContainer.querySelector('[data-year="All"]').classList.add('active');
}

function renderActivities() {
    activityLayers.clearLayers();
    const allLatLngs = [];

    let filteredActivities = allActivities;
    if (activeTypeFilter !== 'All') {
        filteredActivities = filteredActivities.filter(a => a.type === activeTypeFilter);
    }
    if (activeDateFilter !== 'All') {
        filteredActivities = filteredActivities.filter(a => new Date(a.start_date).getFullYear() == activeDateFilter);
    }

    filteredActivities.forEach(activity => {
        if (activity.polyline) {
            const latLngs = polyline.decode(activity.polyline).map(c => [c[0], c[1]]);
            const color = activityColors[activity.type] || activityColors.default;
            const layer = L.polyline(latLngs, { color: color, weight: 2 }).bindPopup(createPopupContent(activity));
            activityLayers.addLayer(layer);
            allLatLngs.push(...latLngs);
        }
    });

    if (allLatLngs.length > 0) {
        map.fitBounds(allLatLngs, { padding: [50, 50] });
    } else {
        map.setView([51.505, -0.09], 5);
    }

    renderHeatmap(filteredActivities);
}

function createPopupContent(activity) {
    let content = `<div style="font-family: sans-serif; font-size: 14px;"><b>${activity.name}</b><br><small>${activity.type}</small><hr style="margin: 5px 0;">`;
    content += `<table>`;
    if (activity.start_date) content += `<tr><td><i class="fa-solid fa-calendar-days"></i></td><td style="padding-left: 8px;">${formatDateTime(activity.start_date)}</td></tr>`;
    if (activity.distance) content += `<tr><td><i class="fa-solid fa-road"></i></td><td style="padding-left: 8px;">${formatDistance(activity.distance)}</td></tr>`;
    if (activity.moving_time) content += `<tr><td><i class="fa-solid fa-stopwatch"></i></td><td style="padding-left: 8px;">${formatTime(activity.moving_time)}</td></tr>`;
    if (activity.elapsed_time) content += `<tr><td><i class="fa-solid fa-clock"></i></td><td style="padding-left: 8px;">${formatTime(activity.elapsed_time)}</td></tr>`;
    if (activity.average_speed) content += `<tr><td><i class="fa-solid fa-gauge-high"></i></td><td style="padding-left: 8px;">${formatSpeed(activity.average_speed)}</td></tr>`;
    if (activity.average_watts) content += `<tr><td><i class="fa-solid fa-bolt"></i></td><td style="padding-left: 8px;">${activity.average_watts.toFixed(0)} W</td></tr>`;
    if (activity.average_heartrate) content += `<tr><td><i class="fa-solid fa-heart-pulse"></i></td><td style="padding-left: 8px;">${activity.average_heartrate.toFixed(0)} bpm (avg) / ${activity.max_heartrate ? activity.max_heartrate.toFixed(0) + ' bpm (max)' : 'N/A'}</td></tr>`;
    content += `</table></div>`;
    return content;
}

// --- Heatmap Logic ---
const HEATMAP_ZOOM = 14;

function latLngToTile(lat, lng, zoom) {
    const x = Math.floor((lng + 180) / 360 * Math.pow(2, zoom));
    const y = Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, zoom));
    return { x, y };
}

function tileToLatLng(x, y, zoom) {
    const n = Math.PI - 2 * Math.PI * y / Math.pow(2, zoom);
    const lat = 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    const lng = x / Math.pow(2, zoom) * 360 - 180;
    return { lat, lng };
}

function calculateHeatmapData(activities, zoom) {
    const tileCounts = {};
    activities.forEach(activity => {
        if (activity.polyline) {
            const decoded = polyline.decode(activity.polyline);
            const uniqueTiles = new Set();
            decoded.forEach(coord => {
                const tile = latLngToTile(coord[0], coord[1], zoom);
                uniqueTiles.add(`${tile.x},${tile.y}`);
            });
            uniqueTiles.forEach(tileKey => {
                tileCounts[tileKey] = (tileCounts[tileKey] || 0) + 1;
            });
        }
    });
    return tileCounts;
}

function renderHeatmap(activities) {
    heatmapLayers.clearLayers();
    const tileCounts = calculateHeatmapData(activities, HEATMAP_ZOOM);

    const counts = Object.values(tileCounts);
    if (counts.length === 0) {
        return; // Nothing to draw
    }

    const maxCount = Math.max(...counts);
    if (maxCount === 0) {
        return; // Avoid division by zero
    }

    for (const tileKey in tileCounts) {
        const [x, y] = tileKey.split(',').map(Number);
        const count = tileCounts[tileKey];

        const northWest = tileToLatLng(x, y, HEATMAP_ZOOM);
        const southEast = tileToLatLng(x + 1, y + 1, HEATMAP_ZOOM);
        const bounds = [[northWest.lat, northWest.lng], [southEast.lat, southEast.lng]];

        const opacity = 0.2 + (count / maxCount) * 0.5; // Scale opacity from 0.2 to 0.7

        const tileLayer = L.rectangle(bounds, {
            color: '#ff0000',
            weight: 0,
            fillOpacity: opacity,
            fillColor: '#ff0000',
            pane: 'heatmapPane' // Assign to the custom pane
        });
        heatmapLayers.addLayer(tileLayer);
    }
}