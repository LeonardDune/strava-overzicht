let allActivities = [];
let activityLayers = L.layerGroup(); // For type-based coloring
let heatmapLayers = L.layerGroup();
let homeCircularLayers = L.layerGroup(); // New layer for home-based circular activities
let normalActivityLayers = L.layerGroup(); // New layer for normal activities
let multiDayLayers = L.layerGroup(); // Placeholder for multi-day activities
let commuteLayers = L.layerGroup(); // New layer for commute activities
let map;
let activeTypeFilter = 'All';
let activeDateFilter = 'All';
let filteredActivities = [];

// Color palette for multi-day journeys
const journeyColors = [
    '#E6B0AA', '#D7BDE2', '#A9CCE3', '#A3E4D7', '#A9DFBF', 
    '#F9E79F', '#F5CBA7', '#D0D3D4', '#AAB7B8', '#CCD1D1',
    '#F1948A', '#C39BD3', '#85C1E9', '#76D7C4', '#82E0AA',
    '#FAD7A0', '#EDBB99', '#AEB6BF', '#95A5A6', '#BFC9CA'
];
let journeyColorMap = new Map();
let nextJourneyColorIndex = 0;

function getJourneyColor(journeyId) {
    if (!journeyColorMap.has(journeyId)) {
        journeyColorMap.set(journeyId, journeyColors[nextJourneyColorIndex % journeyColors.length]);
        nextJourneyColorIndex++;
    }
    return journeyColorMap.get(journeyId);
}

document.addEventListener('DOMContentLoaded', () => {
    const mapElement = document.getElementById('map');
    const authElement = document.getElementById('auth');
    const params = new URLSearchParams(window.location.search);
    const accessToken = params.get('token');

    map = L.map(mapElement).setView([51.505, -0.09], 13);

    map.createPane('heatmapPane');
    map.getPane('heatmapPane').style.zIndex = 390;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    if (accessToken) {
        authElement.style.display = 'none';
        fetchActivities(accessToken);
        fetchAthleteProfile(accessToken); // Fetch athlete profile
    } else {
        mapElement.style.display = 'none';
        document.getElementById('filters').style.display = 'none';
        document.getElementById('header').style.display = 'none'; // Hide header if not logged in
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
        setupLayerControl();
        applyFiltersAndRender();

        map.on('zoomend', () => renderHeatmap());

    } catch (error) {
        console.error('Error:', error);
        alert('Could not load activities.');
    }
}

async function fetchAthleteProfile(token) {
    try {
        const response = await fetch(`/athlete?token=${token}`);
        if (!response.ok) throw new Error(`Failed to fetch profile: ${response.statusText}`);
        const athlete = await response.json();

        const profileInfoDiv = document.getElementById('profile-info');
        profileInfoDiv.innerHTML = `
            <img src="${athlete.profile_medium}" alt="${athlete.firstname} ${athlete.lastname}">
            <span>${athlete.firstname} ${athlete.lastname}</span>
        `;
    } catch (error) {
        console.error('Error fetching athlete profile:', error);
        // Optionally hide profile info section or show a message
    }
}

function setupLayerControl() {
    const overlayMaps = {
        "<i class='fa-solid fa-route'></i> Routes (Type-based)": activityLayers,
        "<i class='fa-solid fa-fire'></i> Heatmap": heatmapLayers,
        "<i class='fa-solid fa-house'></i> Home-based Circular": homeCircularLayers,
        "<i class='fa-solid fa-briefcase'></i> Commute Activities": commuteLayers, // New layer
        "<i class='fa-solid fa-road'></i> Normal Activities": normalActivityLayers,
        "<i class='fa-solid fa-mountain'></i> Multi-day Journeys": multiDayLayers // Placeholder
    };
    L.control.layers(null, overlayMaps, { collapsed: false }).addTo(map);
    
    // Add all layers to map by default, user can toggle them
    map.addLayer(activityLayers);
    map.addLayer(heatmapLayers);
    map.addLayer(homeCircularLayers);
    map.addLayer(commuteLayers); // Add new layer to map by default
    map.addLayer(normalActivityLayers);
    map.addLayer(multiDayLayers);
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
            applyFiltersAndRender();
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
            applyFiltersAndRender();
        });
    });
    dateContainer.querySelector('[data-year="All"]').classList.add('active');
}

function applyFiltersAndRender() {
    let tempFiltered = allActivities;
    if (activeTypeFilter !== 'All') {
        tempFiltered = tempFiltered.filter(a => a.type === activeTypeFilter);
    }
    if (activeDateFilter !== 'All') {
        tempFiltered = tempFiltered.filter(a => new Date(a.start_date).getFullYear() == activeDateFilter);
    }
    filteredActivities = tempFiltered;

    renderAllActivityLayers(); // Render all activity layers based on filters
    renderHeatmap();
}

function renderAllActivityLayers() {
    // Clear all activity-related layers
    activityLayers.clearLayers();
    homeCircularLayers.clearLayers();
    normalActivityLayers.clearLayers();
    multiDayLayers.clearLayers();
    commuteLayers.clearLayers(); // Clear new commute layer

    const allLatLngsForBounds = [];

    filteredActivities.forEach(activity => {
        if (activity.polyline) {
            const latLngs = polyline.decode(activity.polyline).map(c => [c[0], c[1]]);
            allLatLngsForBounds.push(...latLngs);

            // Render for 'Routes (Type-based)' layer
            const typeColor = activityColors[activity.type] || activityColors.default;
            const typeLayer = L.polyline(latLngs, { color: typeColor, weight: 2 }).bindPopup(createPopupContent(activity));
            activityLayers.addLayer(typeLayer);

            // Render for categorized layers
            let categoryColor = typeColor; // Default to type color
            let categoryWeight = 2;
            let categoryDashArray = null;
            let targetLayerGroup;

            if (activity.activity_category === 'Thuisrondje') {
                categoryColor = '#9370DB'; // Medium Purple (same as Walk, but dashed)
                categoryWeight = 1;
                categoryDashArray = '5, 5'; // Dashed
                targetLayerGroup = homeCircularLayers;
            } else if (activity.activity_category === 'Woon-werkverkeer') {
                categoryColor = '#4CAF50'; // Green for commute
                categoryWeight = 2;
                targetLayerGroup = commuteLayers;
            } else if (activity.activity_category === 'Meerdaagse tocht') {
                categoryColor = getJourneyColor(activity.journey_id); // Use unique color for each journey
                categoryWeight = 4; // Make multi-day journeys thicker
                targetLayerGroup = multiDayLayers;
            } else { // Default to 'Gewone activiteit'
                targetLayerGroup = normalActivityLayers;
            }

            const categorizedLayer = L.polyline(latLngs, { 
                color: categoryColor, 
                weight: categoryWeight, 
                dashArray: categoryDashArray 
            }).bindPopup(createPopupContent(activity));
            targetLayerGroup.addLayer(categorizedLayer);
        }
    });

    // Fit bounds based on all currently filtered activities, regardless of which layer is active
    if (allLatLngsForBounds.length > 0) {
        map.fitBounds(allLatLngsForBounds, { padding: [50, 50] });
    } else {
        map.setView([51.505, -0.09], 5);
    }
}

function createPopupContent(activity) {
    let content = `<div class="popup-content"><b>${activity.name}</b><br><small>${activity.type}</small><hr>`;
    content += `<table>`;
    if (activity.activity_category) content += `<tr><td><i class="fa-solid fa-tag"></i></td><td>Category: <b>${activity.activity_category}</b></td></tr>`;
    if (activity.start_date) content += `<tr><td><i class="fa-solid fa-calendar-days"></i></td><td>${formatDateTime(activity.start_date)}</td></tr>`;
    if (activity.distance) content += `<tr><td><i class="fa-solid fa-road"></i></td><td>${formatDistance(activity.distance)}</td></tr>`;
    if (activity.moving_time) content += `<tr><td><i class="fa-solid fa-stopwatch"></i></td><td>${formatTime(activity.moving_time)}</td></tr>`;
    if (activity.elapsed_time) content += `<tr><td><i class="fa-solid fa-clock"></i></td><td>${formatTime(activity.elapsed_time)}</td></tr>`;
    if (activity.average_speed) content += `<tr><td><i class="fa-solid fa-gauge-high"></i></td><td>${formatSpeed(activity.average_speed)}</td></tr>`;
    if (activity.average_watts) content += `<tr><td><i class="fa-solid fa-bolt"></i></td><td>${activity.average_watts.toFixed(0)} W</td></tr>`;
    if (activity.average_heartrate) content += `<tr><td><i class="fa-solid fa-heart-pulse"></i></td><td>${activity.average_heartrate.toFixed(0)} bpm (avg) / ${activity.max_heartrate ? activity.max_heartrate.toFixed(0) + ' bpm (max)' : 'N/A'}</td></tr>`;
    content += `</table></div>`;
    return content;
}

// --- Heatmap Logic ---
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
            for (let i = 0; i < decoded.length; i++) {
                const tile = latLngToTile(decoded[i][0], decoded[i][1], zoom);
                uniqueTiles.add(`${tile.x},${tile.y}`);
            }
            uniqueTiles.forEach(tileKey => {
                tileCounts[tileKey] = (tileCounts[tileKey] || 0) + 1;
            });
        }
    });
    return tileCounts;
}

function getHeatmapColor(count, maxCount) {
    const ratio = Math.min(count / maxCount, 1);
    if (ratio > 0.8) return '#ff0000'; // Red
    if (ratio > 0.6) return '#ff4500'; // OrangeRed
    if (ratio > 0.4) return '#ff7f50'; // Coral
    if (ratio > 0.2) return '#ffa500'; // Orange
    return '#ffff00'; // Yellow
}

function renderHeatmap() {
    heatmapLayers.clearLayers();
    const zoom = map.getZoom();
    const tileCounts = calculateHeatmapData(filteredActivities, zoom);

    const counts = Object.values(tileCounts);
    if (counts.length === 0) return;

    const maxCount = Math.max(...counts);
    if (maxCount === 0) return;

    const heatmapTooltip = document.getElementById('heatmap-tooltip');

    for (const tileKey in tileCounts) {
        const [x, y] = tileKey.split(',').map(Number);
        const count = tileCounts[tileKey];

        const northWest = tileToLatLng(x, y, zoom);
        const southEast = tileToLatLng(x + 1, y + 1, zoom);
        const bounds = [[northWest.lat, northWest.lng], [southEast.lat, southEast.lng]];

        const color = getHeatmapColor(count, maxCount);

        const tileLayer = L.rectangle(bounds, {
            color: color,
            weight: 0,
            fillOpacity: 0.5,
            fillColor: color,
            pane: 'heatmapPane'
        });
        heatmapLayers.addLayer(tileLayer);

        // Add hover events for tooltip
        tileLayer.on('mouseover', (e) => {
            heatmapTooltip.style.display = 'block';
            heatmapTooltip.innerHTML = `Visits: <b>${count}</b>`;
            heatmapTooltip.style.left = e.originalEvent.clientX + 10 + 'px';
            heatmapTooltip.style.top = e.originalEvent.clientY + 10 + 'px';
        });
        tileLayer.on('mouseout', () => {
            heatmapTooltip.style.display = 'none';
        });
        tileLayer.on('mousemove', (e) => {
            heatmapTooltip.style.left = e.originalEvent.clientX + 10 + 'px';
            heatmapTooltip.style.top = e.originalEvent.clientY + 10 + 'px';
        });
    }
}