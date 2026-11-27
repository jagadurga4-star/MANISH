"use strict";

/* =====================================
   BIOMETRIC ATTENDANCE SYSTEM
   ===================================== */

const MODEL_URL =
    "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.3/model/";

const PEOPLE_KEY = "biometricAppRegisteredPeople";
const ATTENDANCE_KEY = "biometricAppAttendance";

const MATCH_DISTANCE = 0.55;

/* =====================================
   HTML ELEMENTS
   ===================================== */

const video = document.getElementById("video");
const canvas = document.getElementById("overlay");

const modelStatus = document.getElementById("modelStatus");
const cameraStatus = document.getElementById("cameraStatus");
const recognitionStatus = document.getElementById("recognitionStatus");

const startCameraBtn = document.getElementById("startCamera");
const stopCameraBtn = document.getElementById("stopCamera");
const switchCameraBtn = document.getElementById("switchCamera");
const pauseRecognitionBtn =
    document.getElementById("pauseRecognition");

const personNameInput = document.getElementById("personName");
const registerPersonBtn = document.getElementById("registerPerson");
const registerMessage = document.getElementById("registerMessage");

const attendanceMode = document.getElementById("attendanceMode");

const totalPeople = document.getElementById("totalPeople");
const todayAttendance = document.getElementById("todayAttendance");
const totalAttendance = document.getElementById("totalAttendance");

const peopleList = document.getElementById("peopleList");
const clearPeopleBtn = document.getElementById("clearPeople");

const manualPerson = document.getElementById("manualPerson");
const markManualBtn = document.getElementById("markManual");
const manualMessage = document.getElementById("manualMessage");

const attendanceSearch = document.getElementById("attendanceSearch");
const attendanceDate = document.getElementById("attendanceDate");
const showAllAttendanceBtn =
    document.getElementById("showAllAttendance");

const exportCSVBtn = document.getElementById("exportCSV");
const clearAttendanceBtn =
    document.getElementById("clearAttendance");

const attendanceTable = document.getElementById("attendanceTable");

const personSummary = document.getElementById("personSummary");

const reportMonth = document.getElementById("reportMonth");
const workingDays = document.getElementById("workingDays");
const generateReportBtn = document.getElementById("generateReport");
const exportMonthlyReportBtn =
    document.getElementById("exportMonthlyReport");

const monthlyReportTable =
    document.getElementById("monthlyReportTable");

const monthlyReportMessage =
    document.getElementById("monthlyReportMessage");

const downloadBackupBtn =
    document.getElementById("downloadBackup");

const chooseBackupBtn =
    document.getElementById("chooseBackup");

const backupFile = document.getElementById("backupFile");
const backupMessage = document.getElementById("backupMessage");

/* =====================================
   DATA
   ===================================== */

let people = loadData(PEOPLE_KEY);
let records = loadData(ATTENDANCE_KEY);

let cameraStream = null;
let modelsLoaded = false;

let recognitionPaused = false;
let recognitionRunning = false;
let cameraFacingMode = "user";

let recognitionTimer = null;

let lastFaces = [];
let lastDetectionTime = 0;

/* =====================================
   LOAD AND SAVE
   ===================================== */

function loadData(key) {
    try {
        const data = JSON.parse(localStorage.getItem(key));
        return Array.isArray(data) ? data : [];
    } catch {
        return [];
    }
}

function savePeople() {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(people));
}

function saveRecords() {
    localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
}

/* =====================================
   DATE AND TIME
   ===================================== */

function getToday() {
    const date = new Date();

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getTime() {
    return new Date().toLocaleTimeString("en-IN");
}

function getCurrentMonth() {
    const date = new Date();

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");

    return `${year}-${month}`;
}

function createId() {
    return Date.now().toString() +
        Math.random().toString(16).slice(2);
}

/* =====================================
   LOAD FACE MODELS
   ===================================== */

async function loadModels() {
    if (modelsLoaded) return true;

    try {
        modelStatus.textContent = "Loading models...";

        await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
        await faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL);
        await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL);

        modelsLoaded = true;
        modelStatus.textContent = "Models loaded";

        return true;
    } catch (error) {
        console.error(error);

        modelStatus.textContent =
            "Model loading failed. Check internet connection.";

        return false;
    }
}

/* =====================================
   CAMERA
   ===================================== */

async function startCamera() {
    if (cameraStream) return;

    try {
        cameraStatus.textContent = "Starting camera...";

        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: cameraFacingMode
            },
            audio: false
        });

        video.srcObject = cameraStream;
        await video.play();

        cameraStatus.textContent = "Camera started";

        const loaded = await loadModels();

        if (loaded) {
            startRecognition();
        }
    } catch (error) {
        console.error(error);

        cameraStatus.textContent =
            "Camera error. Allow camera permission.";
    }
}

function stopCamera() {
    recognitionRunning = false;

    if (recognitionTimer) {
        clearTimeout(recognitionTimer);
        recognitionTimer = null;
    }

    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }

    video.srcObject = null;

    lastFaces = [];
    lastDetectionTime = 0;

    clearCanvas();

    cameraStatus.textContent = "Camera stopped";
    recognitionStatus.textContent = "Recognition stopped";
}

async function switchCamera() {
    const wasRunning = Boolean(cameraStream);

    stopCamera();

    cameraFacingMode =
        cameraFacingMode === "user" ? "environment" : "user";

    if (wasRunning) {
        await startCamera();
    }
}

/* =====================================
   CANVAS
   ===================================== */

function resizeCanvas() {
    if (!video.videoWidth || !video.videoHeight) return;

    if (
        canvas.width !== video.videoWidth ||
        canvas.height !== video.videoHeight
    ) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
    }
}

function clearCanvas() {
    const context = canvas.getContext("2d");

    context.clearRect(0, 0, canvas.width, canvas.height);
}

/* =====================================
   REGISTER PERSON
   ===================================== */

async function registerPerson() {
    const name = personNameInput.value.trim();

    if (!name) {
        registerMessage.textContent = "Enter a name first.";
        return;
    }

    if (!cameraStream) {
        registerMessage.textContent = "Start the camera first.";
        return;
    }

    if (!modelsLoaded) {
        registerMessage.textContent = "Models are not ready.";
        return;
    }

    registerMessage.textContent = "Detecting face...";

    try {
        const result = await faceapi
            .detectSingleFace(
                video,
                new faceapi.TinyFaceDetectorOptions()
            )
            .withFaceLandmarks()
            .withFaceDescriptor();

        if (!result) {
            registerMessage.textContent =
                "Face not detected. Try again.";
            return;
        }

        const alreadyExists = people.some(
            person => person.name.toLowerCase() === name.toLowerCase()
        );

        if (alreadyExists) {
            registerMessage.textContent =
                "This name is already registered.";
            return;
        }

        people.push({
            id: createId(),
            name: name,
            descriptor: Array.from(result.descriptor)
        });

        savePeople();
        updateDisplays();

        personNameInput.value = "";

        registerMessage.textContent =
            `${name} registered successfully.`;

    } catch (error) {
        console.error(error);

        registerMessage.textContent =
            "Registration failed. Try again.";
    }
}

/* =====================================
   FIND MATCHING PERSON
   ===================================== */

function findPerson(descriptor) {
    let bestPerson = null;
    let bestDistance = Infinity;

    people.forEach(person => {
        if (!Array.isArray(person.descriptor)) return;

        const storedDescriptor =
            new Float32Array(person.descriptor);

        const distance = faceapi.euclideanDistance(
            descriptor,
            storedDescriptor
        );

        if (distance < bestDistance) {
            bestDistance = distance;
            bestPerson = person;
        }
    });

    if (bestDistance <= MATCH_DISTANCE) {
        return bestPerson;
    }

    return null;
}

/* =====================================
   FACE RECOGNITION
   ===================================== */

function startRecognition() {
    if (recognitionRunning) return;

    recognitionRunning = true;

    async function detectFaces() {
        if (!recognitionRunning) return;

        if (recognitionPaused) {
            drawLastFaces();

            recognitionTimer = setTimeout(detectFaces, 150);
            return;
        }

        if (
            !cameraStream ||
            !modelsLoaded ||
            video.readyState < 2
        ) {
            recognitionTimer = setTimeout(detectFaces, 150);
            return;
        }

        try {
            resizeCanvas();

            const detections = await faceapi
                .detectAllFaces(
                    video,
                    new faceapi.TinyFaceDetectorOptions({
                        inputSize: 320,
                        scoreThreshold: 0.5
                    })
                )
                .withFaceLandmarks()
                .withFaceDescriptors();

            if (detections.length > 0) {
                lastFaces = detections.map(detection => {
                    const person = findPerson(
                        detection.descriptor
                    );

                    return {
                        box: detection.detection.box,
                        name: person ? person.name : "Unknown",
                        person: person
                    };
                });

                lastDetectionTime = Date.now();

                if (attendanceMode.value === "automatic") {
                    lastFaces.forEach(face => {
                        if (face.person) {
                            markAutomaticAttendance(face.person);
                        }
                    });
                }

                recognitionStatus.textContent = "Face detected";

            } else {
                // Keep the last box visible for 3 seconds.
                if (Date.now() - lastDetectionTime > 3000) {
                    lastFaces = [];
                }

                recognitionStatus.textContent =
                    "Looking for faces...";
            }

            drawLastFaces();

        } catch (error) {
            console.error("Detection error:", error);
        }

        recognitionTimer = setTimeout(detectFaces, 150);
    }

    detectFaces();
}

/* =====================================
   DRAW FACE BOX AND NORMAL NAME
   ===================================== */

function drawLastFaces() {
    if (!canvas.width || !canvas.height) return;

    const context = canvas.getContext("2d");

    context.clearRect(0, 0, canvas.width, canvas.height);

    lastFaces.forEach(face => {
        const box = face.box;

        // Draw face box
        context.lineWidth = 3;
        context.strokeStyle = face.person
            ? "#39e75f"
            : "#ff5252";

        context.strokeRect(
            box.x,
            box.y,
            box.width,
            box.height
        );

        // Draw name normally, not mirrored
        context.save();

        context.font = "16px Trebuchet MS";
        context.fillStyle = face.person
            ? "#39e75f"
            : "#ff5252";

        context.translate(2 * box.x, 0);
        context.scale(-1, 1);

        context.fillText(
            face.name,
            box.x,
            Math.max(20, box.y - 8)
        );

        context.restore();
    });
}

/* =====================================
   PAUSE / RESUME
   ===================================== */

function togglePause() {
    recognitionPaused = !recognitionPaused;

    if (recognitionPaused) {
        pauseRecognitionBtn.textContent =
            "Resume Recognition";

        recognitionStatus.textContent =
            "Recognition paused";

        drawLastFaces();

    } else {
        pauseRecognitionBtn.textContent =
            "Pause Recognition";

        recognitionStatus.textContent =
            "Recognition resumed";
    }
}

/* =====================================
   AUTOMATIC ATTENDANCE
   ===================================== */

function markAutomaticAttendance(person) {
    const today = getToday();

    const alreadyMarked = records.some(record =>
        record.personId === person.id &&
        record.date === today
    );

    if (alreadyMarked) return;

    addRecord(person, "Automatic");
}

/* =====================================
   MANUAL ATTENDANCE
   ===================================== */

function markManualAttendance() {
    const personId = manualPerson.value;

    if (!personId) {
        manualMessage.textContent = "Select a person.";
        return;
    }

    const person = people.find(
        item => item.id === personId
    );

    if (!person) {
        manualMessage.textContent = "Person not found.";
        return;
    }

    const alreadyMarked = records.some(record =>
        record.personId === person.id &&
        record.date === getToday()
    );

    if (alreadyMarked) {
        manualMessage.textContent =
            "Attendance already marked today.";
        return;
    }

    addRecord(person, "Manual");

    manualMessage.textContent =
        `Attendance marked for ${person.name}.`;
}

/* =====================================
   ADD ATTENDANCE RECORD
   ===================================== */

function addRecord(person, method) {
    records.unshift({
        id: createId(),
        personId: person.id,
        name: person.name,
        date: getToday(),
        time: getTime(),
        method: method
    });

    saveRecords();
    updateDisplays();
}

/* =====================================
   PEOPLE LIST
   ===================================== */

function renderPeople() {
    peopleList.innerHTML = "";

    manualPerson.innerHTML =
        '<option value="">Select Person</option>';

    people.forEach(person => {
        const li = document.createElement("li");

        const name = document.createElement("span");
        name.textContent = person.name;

        const button = document.createElement("button");
        button.textContent = "Delete";
        button.type = "button";

        button.addEventListener("click", () => {
            deletePerson(person.id);
        });

        li.appendChild(name);
        li.appendChild(button);

        peopleList.appendChild(li);

        const option = document.createElement("option");
        option.value = person.id;
        option.textContent = person.name;

        manualPerson.appendChild(option);
    });
}

function deletePerson(id) {
    const person = people.find(item => item.id === id);

    if (!person) return;

    if (!confirm(`Delete ${person.name}?`)) return;

    people = people.filter(item => item.id !== id);

    savePeople();
    updateDisplays();
}

function clearPeople() {
    if (!confirm("Delete all registered people?")) return;

    people = [];

    savePeople();
    updateDisplays();
}

/* =====================================
   ATTENDANCE TABLE
   ===================================== */

function renderAttendance() {
    let tbody = attendanceTable.querySelector("tbody");

    if (!tbody) {
        tbody = document.createElement("tbody");
        attendanceTable.appendChild(tbody);
    }

    tbody.innerHTML = "";

    const search = attendanceSearch.value.toLowerCase().trim();
    const selectedDate = attendanceDate.value;

    const filtered = records.filter(record => {
        const nameMatches =
            record.name.toLowerCase().includes(search);

        const dateMatches =
            !selectedDate || record.date === selectedDate;

        return nameMatches && dateMatches;
    });

    filtered.forEach(record => {
        const row = document.createElement("tr");

        [
            record.name,
            record.date,
            record.time,
            record.method
        ].forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        });

        const actionCell = document.createElement("td");

        const deleteButton = document.createElement("button");
        deleteButton.textContent = "Delete";
        deleteButton.type = "button";

        deleteButton.addEventListener("click", () => {
            deleteRecord(record.id);
        });

        actionCell.appendChild(deleteButton);
        row.appendChild(actionCell);

        tbody.appendChild(row);
    });
}

function deleteRecord(id) {
    if (!confirm("Delete this attendance record?")) return;

    records = records.filter(record => record.id !== id);

    saveRecords();
    updateDisplays();
}

function clearAttendance() {
    if (!confirm("Delete all attendance records?")) return;

    records = [];

    saveRecords();
    updateDisplays();
}

/* =====================================
   PERSON SUMMARY
   ===================================== */

function renderSummary() {
    personSummary.innerHTML = "";

    people.forEach(person => {
        const count = records.filter(
            record => record.personId === person.id
        ).length;

        const li = document.createElement("li");

        li.textContent =
            `${person.name} - ${count} attendance record(s)`;

        personSummary.appendChild(li);
    });
}

/* =====================================
   DASHBOARD
   ===================================== */

function updateDashboard() {
    const today = getToday();

    const presentToday = new Set(
        records
            .filter(record => record.date === today)
            .map(record => record.personId)
    );

    totalPeople.textContent = people.length;
    todayAttendance.textContent = presentToday.size;
    totalAttendance.textContent = records.length;
}

/* =====================================
   UPDATE ALL DISPLAYS
   ===================================== */

function updateDisplays() {
    renderPeople();
    renderAttendance();
    renderSummary();
    updateDashboard();
}

/* =====================================
   CSV EXPORT
   ===================================== */

function csvValue(value) {
    return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadCSV(filename, rows) {
    const csv = rows
        .map(row => row.map(csvValue).join(","))
        .join("\r\n");

    const blob = new Blob(
        ["\uFEFF" + csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
}

function exportAttendanceCSV() {
    const rows = [
        ["Name", "Date", "Time", "Method"]
    ];

    records.forEach(record => {
        rows.push([
            record.name,
            record.date,
            record.time,
            record.method
        ]);
    });

    downloadCSV("attendance_records.csv", rows);
}

/* =====================================
   MONTHLY REPORT
   ===================================== */

function generateMonthlyReport() {
    const month = reportMonth.value || getCurrentMonth();
    const days = Number(workingDays.value);

    if (days < 1 || days > 31) {
        monthlyReportMessage.textContent =
            "Working days must be between 1 and 31.";
        return;
    }

    let tbody = monthlyReportTable.querySelector("tbody");

    if (!tbody) {
        tbody = document.createElement("tbody");
        monthlyReportTable.appendChild(tbody);
    }

    tbody.innerHTML = "";

    people.forEach(person => {
        const presentDays = new Set(
            records
                .filter(record =>
                    record.personId === person.id &&
                    record.date.startsWith(month)
                )
                .map(record => record.date)
        ).size;

        const percentage = (presentDays / days) * 100;

        const row = document.createElement("tr");

        [
            person.name,
            presentDays,
            days,
            `${percentage.toFixed(1)}%`
        ].forEach(value => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        });

        tbody.appendChild(row);
    });

    monthlyReportMessage.textContent =
        `Monthly report generated for ${month}.`;
}

function exportMonthlyCSV() {
    const month = reportMonth.value || getCurrentMonth();
    const days = Number(workingDays.value);

    if (days < 1 || days > 31) {
        monthlyReportMessage.textContent =
            "Working days must be between 1 and 31.";
        return;
    }

    const rows = [
        ["Name", "Present Days", "Working Days", "Attendance %"]
    ];

    people.forEach(person => {
        const presentDays = new Set(
            records
                .filter(record =>
                    record.personId === person.id &&
                    record.date.startsWith(month)
                )
                .map(record => record.date)
        ).size;

        const percentage = (presentDays / days) * 100;

        rows.push([
            person.name,
            presentDays,
            days,
            `${percentage.toFixed(1)}%`
        ]);
    });

    downloadCSV(`monthly_report_${month}.csv`, rows);
}

/* =====================================
   BACKUP
   ===================================== */

function downloadBackup() {
    const backup = {
        people: people,
        attendance: records
    };

    const blob = new Blob(
        [JSON.stringify(backup, null, 2)],
        { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = "attendance_backup.json";

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);

    backupMessage.textContent = "Backup downloaded.";
}

/* =====================================
   RESTORE BACKUP
   ===================================== */

async function restoreBackup() {
    const file = backupFile.files[0];

    if (!file) {
        backupMessage.textContent = "Choose a backup file.";
        return;
    }

    try {
        const data = JSON.parse(await file.text());

        if (
            !Array.isArray(data.people) ||
            !Array.isArray(data.attendance)
        ) {
            backupMessage.textContent = "Invalid backup file.";
            return;
        }

        if (!confirm("Replace current data with this backup?")) {
            return;
        }

        people = data.people;
        records = data.attendance;

        savePeople();
        saveRecords();
        updateDisplays();

        backupMessage.textContent = "Backup restored.";

    } catch (error) {
        console.error(error);

        backupMessage.textContent =
            "Could not restore backup.";
    }
}

/* =====================================
   BUTTON EVENTS
   ===================================== */

startCameraBtn.addEventListener("click", startCamera);
stopCameraBtn.addEventListener("click", stopCamera);
switchCameraBtn.addEventListener("click", switchCamera);

pauseRecognitionBtn.addEventListener(
    "click",
    togglePause
);

registerPersonBtn.addEventListener(
    "click",
    registerPerson
);

markManualBtn.addEventListener(
    "click",
    markManualAttendance
);

clearPeopleBtn.addEventListener(
    "click",
    clearPeople
);

clearAttendanceBtn.addEventListener(
    "click",
    clearAttendance
);

attendanceSearch.addEventListener(
    "input",
    renderAttendance
);

attendanceDate.addEventListener(
    "change",
    renderAttendance
);

showAllAttendanceBtn.addEventListener("click", () => {
    attendanceSearch.value = "";
    attendanceDate.value = "";

    renderAttendance();
});

exportCSVBtn.addEventListener(
    "click",
    exportAttendanceCSV
);

generateReportBtn.addEventListener(
    "click",
    generateMonthlyReport
);

exportMonthlyReportBtn.addEventListener(
    "click",
    exportMonthlyCSV
);

downloadBackupBtn.addEventListener(
    "click",
    downloadBackup
);

chooseBackupBtn.addEventListener("click", () => {
    backupFile.click();
});

backupFile.addEventListener(
    "change",
    restoreBackup
);

/* =====================================
   INITIAL SETUP
   ===================================== */

reportMonth.value = getCurrentMonth();

updateDisplays();

if (!navigator.mediaDevices?.getUserMedia) {
    cameraStatus.textContent =
        "Camera is not supported in this browser.";
}