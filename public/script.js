let allActivities = [];
let activityLayers = L.layerGroup();
let map;
let activeTypeFilter = 'All';
let activeDateFilter = 'All';

document.addEventListener('DOMContentLoaded', () => {
    const mapElement = document.getElementById('map');
    const authElement = document.getElementById('auth');
    const params = new URLSearchParams(window.location.search);
    const accessToken = params.get('token');

    map = L.map(mapElement).setView([51.505, -0.09], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    activityLayers.addTo(map);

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
    // Type Filters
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

    // Date Filters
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
            
            const layer = L.polyline(latLngs, { color: color, weight: 2 })
                .bindPopup(createPopupContent(activity));
            
            activityLayers.addLayer(layer);
            allLatLngs.push(...latLngs);
        }
    });

    if (allLatLngs.length > 0) {
        map.fitBounds(allLatLngs, { padding: [50, 50] });
    } else {
        map.setView([51.505, -0.09], 5);
    }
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