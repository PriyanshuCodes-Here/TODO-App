import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, addDoc, updateDoc, deleteDoc, onSnapshot, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// --- Global Variables and Configuration ---
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

let app, db, auth, userId;
const TASK_COLLECTION = 'my_tasks';
let isAuthReady = false;

// --- DOM Elements ---
const todoList = document.getElementById('todo-list');
const addTodoForm = document.getElementById('add-todo-form');
const todoInput = document.getElementById('todo-input');
const addButton = document.getElementById('add-button');
const loadingMessage = document.getElementById('loading-message');
const emptyState = document.getElementById('empty-state');
const authStatus = document.getElementById('auth-status');
const userIdDisplay = document.getElementById('user-id-display');

/**
 * Simple helper to map Firestore document data.
 */
const mapDocToTodo = (docSnapshot) => ({
    id: docSnapshot.id,
    ...docSnapshot.data()
});

// --- Database Connection Setup (Initialization & Authentication) ---

const connectToFireStore = async () => {
    try {
        if (Object.keys(firebaseConfig).length === 0) {
             authStatus.textContent = 'Error: Firebase config missing.';
             throw new Error('Firebase configuration is empty.');
        }

        app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        auth = getAuth(app);
        
        authStatus.textContent = 'Database Status: Connecting...';
        
        // Use the initial custom token if available, otherwise sign in anonymously
        if (initialAuthToken) {
            await signInWithCustomToken(auth, initialAuthToken);
        } else {
            await signInAnonymously(auth);
        }

        // Listen for auth state changes to set up Firestore listener
        onAuthStateChanged(auth, (user) => {
            if (user) {
                userId = user.uid;
                isAuthReady = true;
                authStatus.textContent = 'Database Status: Ready (Authenticated)';
                userIdDisplay.textContent = `User ID: ${userId}`;
                addButton.disabled = false;
                
                // Start watching for real-time changes
                watchForTaskChanges();
            } else {
                // This might happen if the token expires or sign in fails
                isAuthReady = true; 
                userId = null;
                authStatus.textContent = 'Database Status: Connection Failed';
                userIdDisplay.textContent = 'Please refresh to try again.';
                addButton.disabled = true;
                loadingMessage.textContent = 'Authentication required to load tasks.';
            }
        });

    } catch (error) {
        console.error("Database connection failed:", error);
        authStatus.textContent = `Error: ${error.message}`;
        loadingMessage.textContent = 'Failed to load application. Check console for details.';
    }
};

// --- CRUD Operations ---

/**
 * CREATE: Adds a new todo item to Firestore.
 */
addTodoForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskText = todoInput.value.trim();
    if (!taskText || !isAuthReady || !userId) return;

    try {
        const tasksCollectionRef = collection(db, `/artifacts/${appId}/public/data/${TASK_COLLECTION}`);
        
        await addDoc(tasksCollectionRef, {
            task: taskText,
            completed: false,
            createdAt: Date.now(),
            ownerId: userId 
        });

        todoInput.value = ''; // Clear input
    } catch (error) {
        console.error("Error adding document: ", error);
        displayNotification('Failed to add task.', 'error');
    }
});

/**
 * UPDATE: Toggles the completed status of a task.
 */
const markTaskComplete = async (id, currentStatus) => {
    if (!isAuthReady || !userId) return;
    try {
        const todoDocRef = doc(db, `/artifacts/${appId}/public/data/${TASK_COLLECTION}`, id);
        await updateDoc(todoDocRef, {
            completed: !currentStatus
        });
    } catch (error) {
        console.error("Error updating document: ", error);
        displayNotification('Failed to update task status.', 'error');
    }
};

/**
 * DELETE: Deletes a task item.
 */
const removeTask = async (id) => {
    if (!isAuthReady || !userId) return;
    try {
        const todoDocRef = doc(db, `/artifacts/${appId}/public/data/${TASK_COLLECTION}`, id);
        await deleteDoc(todoDocRef);
    } catch (error) {
        console.error("Error deleting document: ", error);
        displayNotification('Failed to delete task.', 'error');
    }
};

// --- UI Rendering (Read) ---

/**
 * Renders the list of todos based on the current data.
 */
const renderTasks = (todos) => {
    todoList.innerHTML = '';
    
    // Sort by completion status (incomplete first) then by creation time
    const sortedTodos = todos.sort((a, b) => {
        if (a.completed !== b.completed) {
            return a.completed ? 1 : -1;
        }
        return a.createdAt - b.createdAt;
    });

    if (sortedTodos.length === 0) {
        emptyState.classList.remove('hidden');
    } else {
        emptyState.classList.add('hidden');
    }

    sortedTodos.forEach(todo => {
        const listItem = document.createElement('div');
        listItem.className = `todo-item flex items-center justify-between p-3 rounded-xl shadow-sm ${todo.completed ? 'bg-green-50' : 'bg-white hover:bg-gray-50'} border border-gray-100`;
        listItem.innerHTML = `
            <div class="flex items-center flex-grow min-w-0">
                <!-- Toggle Button -->
                <button class="toggle-btn w-6 h-6 rounded-full border-2 mr-3 flex items-center justify-center transition-all ${todo.completed ? 'bg-green-500 border-green-500' : 'border-gray-300 hover:bg-indigo-100'}" data-id="${todo.id}" aria-label="Toggle completion status">
                    <svg class="w-4 h-4 text-white ${todo.completed ? 'opacity-100' : 'opacity-0'}" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"></path></svg>
                </button>
                <!-- Task Text -->
                <span class="text-gray-800 break-words flex-grow min-w-0 ${todo.completed ? 'line-through text-gray-500' : 'font-medium'}">
                    ${todo.task}
                </span>
            </div>
            <!-- Delete Button -->
            <button class="delete-btn ml-4 text-red-400 hover:text-red-600 transition duration-150 p-1 rounded-full hover:bg-red-50" data-id="${todo.id}" aria-label="Delete task">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
            </button>
        `;

        // Attach event listeners for the new elements
        listItem.querySelector('.toggle-btn').onclick = () => markTaskComplete(todo.id, todo.completed);
        listItem.querySelector('.delete-btn').onclick = () => removeTask(todo.id);

        todoList.appendChild(listItem);
    });
    loadingMessage.classList.add('hidden');
};

/**
 * READ: Sets up the real-time listener to keep the task list in sync with the database.
 */
const watchForTaskChanges = () => {
    if (!db || !isAuthReady || !userId) return;

    try {
        const tasksCollectionRef = collection(db, `/artifacts/${appId}/public/data/${TASK_COLLECTION}`);
        
        // Get all documents in the public 'tasks' collection
        const q = query(tasksCollectionRef);

        // Use onSnapshot for real-time updates (Read/Retrieve)
        onSnapshot(q, (snapshot) => {
            const todos = [];
            snapshot.forEach(doc => {
                todos.push(mapDocToTodo(doc));
            });
            renderTasks(todos);
        }, (error) => {
            console.error("Error listening to Firestore: ", error);
            loadingMessage.textContent = 'Failed to load tasks in real-time.';
            displayNotification('A connection error occurred with the database.', 'error');
        });

    } catch (error) {
        console.error("Error setting up real-time listener:", error);
        loadingMessage.textContent = 'Failed to initialize database listener.';
    }
};

// --- Custom Notification (Replaces alert()) ---
function displayNotification(message, type = 'info') {
    let existingAlert = document.getElementById('custom-alert');
    if (existingAlert) existingAlert.remove();

    const colors = {
        'error': {bg: 'bg-red-100', text: 'text-red-800', border: 'border-red-400'},
        'info': {bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-400'}
    };
    const color = colors[type] || colors['info'];

    const alertDiv = document.createElement('div');
    alertDiv.id = 'custom-alert';
    alertDiv.className = `fixed top-4 right-4 z-50 p-4 rounded-xl shadow-lg border-l-4 ${color.bg} ${color.text} ${color.border} max-w-sm transition-all duration-300 transform translate-x-full opacity-0`;
    alertDiv.innerHTML = `
        <div class="flex items-center">
            <svg class="w-6 h-6 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${type === 'error' ? 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z' : 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z'}"></path></svg>
            <span>${message}</span>
        </div>
    `;
    document.body.appendChild(alertDiv);

    // Show animation
    setTimeout(() => {
        alertDiv.classList.remove('translate-x-full', 'opacity-0');
    }, 10);

    // Hide after 5 seconds
    setTimeout(() => {
        alertDiv.classList.add('translate-x-full', 'opacity-0');
        setTimeout(() => alertDiv.remove(), 300);
    }, 5000);
}

// Initialize the application
connectToFireStore();