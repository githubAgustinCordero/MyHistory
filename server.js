const express = require('express');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const session = require('express-session');
const multer = require('multer');
const Database = require('./database');
const os = require('os');
const fs = require('fs');
const { exec } = require('child_process');

// Estado previo para calcular tasas de red
let prevNet = null;
let prevNetTime = 0;

const app = express();
const PORT = process.env.PORT || 3003;
// Secrets desde variables de entorno; define JWT_SECRET/SESSION_SECRET en systemd o entorno
const JWT_SECRET = process.env.JWT_SECRET || 'biografia_colaborativa_secret_2025';
const SESSION_SECRET = process.env.SESSION_SECRET || JWT_SECRET;

// Asegurar directorios de subida y configuración de multer para uploads
const uploadsRoot = path.join(__dirname, 'uploads');
const profileUploadsDir = path.join(uploadsRoot, 'profiles');

// Crear directorios si no existen (idempotente)
try {
  if (!fs.existsSync(uploadsRoot)) fs.mkdirSync(uploadsRoot, { recursive: true });
  if (!fs.existsSync(profileUploadsDir)) fs.mkdirSync(profileUploadsDir, { recursive: true });
} catch (e) {
  console.error('No se pudo crear el directorio de uploads:', e.message);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, profileUploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'profile-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB límite
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos de imagen'), false);
    }
  }
});

// Inicializar base de datos SQLite
const db = new Database();

// Middleware
app.use(cors({
  origin: ['https://agubot.ddns.net', 'http://localhost:3003', 'http://localhost:3000'],
  credentials: true
}));

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Servir archivos de uploads
app.use('/uploads', express.static(uploadsRoot));

app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { 
    secure: false,
    maxAge: 24 * 60 * 60 * 1000 // 24 horas
  }
}));

// Middleware de autenticación
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token de acceso requerido' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Token inválido o expirado' });
    }
    req.user = user;
    next();
  });
};

// ===== RUTAS PÚBLICAS =====

app.get('/api/health', async (req, res) => {
  try {
    const userCount = await db.countUsers();
    res.json({ 
      status: 'OK', 
      message: 'MyHistory funcionando correctamente',
      timestamp: new Date().toISOString(),
      users: userCount,
      database: 'SQLite'
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'Error conectando a la base de datos',
      error: error.message
    });
  }
});

// Estadísticas del sistema (Raspberry Pi)
app.get('/api/system-stats', async (req, res) => {
  try {
    const uptime = os.uptime();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const load = os.loadavg();
    const cpus = os.cpus();
    const cpuModel = cpus && cpus.length ? cpus[0].model : 'N/A';
    const cpuCount = cpus ? cpus.length : 0;
    const platform = os.platform();
    const release = os.release();
    const arch = os.arch();

  // Temperatura CPU (si existe)
    let cpuTemp = null;
    try {
      const tempRaw = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8');
      const t = parseInt(tempRaw.trim(), 10);
      if (!isNaN(t)) cpuTemp = t / 1000.0; // °C
    } catch (_) {
      cpuTemp = null;
    }

    // Uso de disco en la raíz
    const disk = await new Promise((resolve) => {
      exec('df -k /', (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const lines = stdout.trim().split('\n');
        if (lines.length < 2) return resolve(null);
        const parts = lines[1].split(/\s+/);
        // Filesystem Size Used Avail Use% Mounted
        const sizeKB = parseInt(parts[1], 10) || 0;
        const usedKB = parseInt(parts[2], 10) || 0;
        const availKB = parseInt(parts[3], 10) || 0;
        const usePct = parts[4] || '';
        resolve({ sizeKB, usedKB, availKB, usePct });
      });
    });

    // Uso de disco del webroot
    const webDisk = await new Promise((resolve) => {
      exec('df -k /var/www/agubot.ddns.net', (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const lines = stdout.trim().split('\n');
        if (lines.length < 2) return resolve(null);
        const parts = lines[1].split(/\s+/);
        const sizeKB = parseInt(parts[1], 10) || 0;
        const usedKB = parseInt(parts[2], 10) || 0;
        const availKB = parseInt(parts[3], 10) || 0;
        const usePct = parts[4] || '';
        resolve({ sizeKB, usedKB, availKB, usePct });
      });
    });

    // Temperatura GPU (Raspberry) si vcgencmd está disponible
    const gpuTemp = await new Promise((resolve) => {
      exec('vcgencmd measure_temp', (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const m = stdout.match(/temp=([0-9.]+)'C/);
        resolve(m ? parseFloat(m[1]) : null);
      });
    });

    // Info del servicio myhistory
    const serviceInfo = await new Promise((resolve) => {
      exec('systemctl show myhistory -p ActiveState -p ActiveEnterTimestamp -p MainPID --no-pager', (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const map = {};
        stdout.trim().split('\n').forEach(line => {
          const [k, v] = line.split('=');
          if (k) map[k.trim()] = (v || '').trim();
        });
        resolve({
          name: 'myhistory',
          state: map.ActiveState || 'unknown',
          activeSince: map.ActiveEnterTimestamp || null,
          mainPid: map.MainPID ? parseInt(map.MainPID, 10) : null
        });
      });
    });

    // Estadísticas de red desde /proc/net/dev y cálculo de tasas
    const now = Date.now();
    const netRaw = fs.readFileSync('/proc/net/dev', 'utf8');
    const lines = netRaw.split('\n').slice(2); // saltar cabeceras
    const interfaces = [];
    lines.forEach(l => {
      if (!l.trim()) return;
      const [ifNamePart, dataPart] = l.split(':');
      if (!ifNamePart || !dataPart) return;
      const name = ifNamePart.trim();
      if (name === 'lo') return; // ignorar loopback
      const cols = dataPart.trim().split(/\s+/);
      const rxBytes = parseInt(cols[0], 10) || 0;
      const txBytes = parseInt(cols[8], 10) || 0;
      interfaces.push({ name, rxBytes, txBytes });
    });

    let totalRxRate = null, totalTxRate = null;
    const withRates = interfaces.map(intf => ({ ...intf }));
    if (prevNet && prevNetTime && (now > prevNetTime)) {
      const dt = (now - prevNetTime) / 1000.0;
      let sumRx = 0, sumTx = 0;
      withRates.forEach(intf => {
        const prev = prevNet[intf.name];
        if (prev) {
          intf.rxRateBps = Math.max(0, (intf.rxBytes - prev.rxBytes)) / dt;
          intf.txRateBps = Math.max(0, (intf.txBytes - prev.txBytes)) / dt;
          sumRx += intf.rxRateBps; sumTx += intf.txRateBps;
        } else {
          intf.rxRateBps = null; intf.txRateBps = null;
        }
      });
      totalRxRate = sumRx; totalTxRate = sumTx;
    }
    // actualizar prev
    prevNet = {};
    withRates.forEach(intf => { prevNet[intf.name] = { rxBytes: intf.rxBytes, txBytes: intf.txBytes }; });
    prevNetTime = now;

    res.json({
      uptime,
      memory: {
        total: totalMem,
        free: freeMem,
        used: usedMem,
        usedPercent: totalMem ? (usedMem / totalMem) : 0
      },
      load,
      cpu: { model: cpuModel, count: cpuCount },
      os: { platform, release, arch },
      temperature: cpuTemp,
      gpuTemperature: gpuTemp,
      disk,
      webDisk,
      service: serviceInfo,
      network: { totalRxRateBps: totalRxRate, totalTxRateBps: totalTxRate, interfaces: withRates }
    });
  } catch (error) {
    console.error('Error obteniendo estadísticas del sistema:', error);
    res.status(500).json({ error: 'No se pudieron obtener estadísticas' });
  }
});

// Upload de foto de perfil
app.post('/api/upload-profile-picture', authenticateToken, upload.single('profileImage'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No se recibió ningún archivo' });
    }

    const imagePath = `/uploads/profiles/${req.file.filename}`;
    
    // Actualizar la foto de perfil en la base de datos
    await db.updateProfileImage(req.user.userId, imagePath);
    
    res.json({
      message: 'Foto de perfil actualizada correctamente',
      imageUrl: imagePath
    });
  } catch (error) {
    console.error('Error subiendo foto de perfil:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// REGISTRO
app.post('/api/register', async (req, res) => {
  try {
    const { username, email, password, full_name, bio, birth_date, location } = req.body;
    
    if (!username || !email || !password || !full_name) {
      return res.status(400).json({ 
        error: 'Username, email, contraseña y nombre completo son requeridos' 
      });
    }

    // Verificar si el usuario ya existe
    const existingUser = await db.findUser(email);
    if (existingUser) {
      return res.status(409).json({ 
        error: 'El email o username ya está registrado' 
      });
    }

    // Hash de la contraseña
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Crear nuevo usuario
    const newUser = await db.createUser({
      username,
      email,
      password: hashedPassword,
      full_name,
      bio: bio || '',
      birth_date,
      location: location || ''
    });

    res.status(201).json({
      message: 'Usuario registrado correctamente',
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        full_name: newUser.full_name,
        bio: newUser.bio,
        created_at: newUser.created_at
      }
    });

  } catch (error) {
    console.error('Error en registro:', error);
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'El email o username ya está registrado' });
    } else {
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
});

// UPDATE PROFILE
app.put('/api/profile', authenticateToken, async (req, res) => {
  try {
    const { full_name, email, birth_date, location, bio } = req.body;
    
    await db.updateUserProfile(req.user.userId, {
      full_name,
      email,
      birth_date,
      location,
      bio
    });
    
    res.json({ message: 'Perfil actualizado correctamente' });
  } catch (error) {
    console.error('Error actualizando perfil:', error);
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'El email ya está en uso' });
    } else {
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
});

// LOGIN
app.post('/api/login', async (req, res) => {
  try {
    const { emailOrUsername, password } = req.body;
    
    if (!emailOrUsername || !password) {
      return res.status(400).json({ 
        error: 'Email/Username y contraseña son requeridos' 
      });
    }

    // Buscar usuario
    const user = await db.findUser(emailOrUsername);
    if (!user) {
      return res.status(401).json({ 
        error: 'Credenciales incorrectas' 
      });
    }

    // Verificar contraseña
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ 
        error: 'Credenciales incorrectas' 
      });
    }

    // Generar token JWT
    const token = jwt.sign(
      { 
        userId: user.id, 
        username: user.username,
        email: user.email,
        full_name: user.full_name
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login exitoso',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        bio: user.bio,
        profile_image: user.profile_image
      }
    });

  } catch (error) {
    console.error('Error en login:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// ===== RUTAS PROTEGIDAS =====

// Verificar token
app.get('/api/verify-token', authenticateToken, (req, res) => {
  res.json({
    valid: true,
    user: {
      id: req.user.userId,
      username: req.user.username,
      email: req.user.email,
      full_name: req.user.full_name
    }
  });
});

// Obtener perfil propio
app.get('/api/profile', authenticateToken, async (req, res) => {
  try {
    const user = await db.findUserById(req.user.userId);
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    res.json(user);
  } catch (error) {
    console.error('Error obteniendo perfil:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Obtener perfil de otro usuario
app.get('/api/user/:userId', authenticateToken, async (req, res) => {
  try {
    const user = await db.findUserById(req.params.userId);
    if (!user) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    res.json(user);
  } catch (error) {
    console.error('Error obteniendo usuario:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Buscar usuarios
app.get('/api/search-users', authenticateToken, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) {
      return res.json([]);
    }

    const users = await db.searchUsers(q, req.user.userId);
    res.json(users);
  } catch (error) {
    console.error('Error buscando usuarios:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Enviar solicitud de amistad
app.post('/api/friend-request/:userId', authenticateToken, async (req, res) => {
  try {
    const friendId = parseInt(req.params.userId);
    
    if (friendId === req.user.userId) {
      return res.status(400).json({ error: 'No puedes enviarte una solicitud a ti mismo' });
    }

    await db.sendFriendRequest(req.user.userId, friendId);
    
    res.json({ message: 'Solicitud de amistad enviada' });
  } catch (error) {
    console.error('Error enviando solicitud:', error);
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'Ya existe una solicitud pendiente' });
    } else {
      res.status(500).json({ error: 'Error interno del servidor' });
    }
  }
});

// Obtener solicitudes de amistad pendientes
app.get('/api/pending-requests', authenticateToken, async (req, res) => {
  try {
    const requests = await db.getPendingFriendRequests(req.user.userId);
    res.json(requests);
  } catch (error) {
    console.error('Error obteniendo solicitudes:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Aceptar solicitud de amistad
app.post('/api/accept-friend/:userId', authenticateToken, async (req, res) => {
  try {
    const friendId = parseInt(req.params.userId);
    await db.acceptFriendRequest(req.user.userId, friendId);
    
    res.json({ message: 'Solicitud de amistad aceptada' });
  } catch (error) {
    console.error('Error aceptando solicitud:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Rechazar solicitud de amistad
app.post('/api/reject-friend/:userId', authenticateToken, async (req, res) => {
  try {
    const friendId = parseInt(req.params.userId);
    await db.rejectFriendRequest(req.user.userId, friendId);
    
    res.json({ message: 'Solicitud de amistad rechazada' });
  } catch (error) {
    console.error('Error rechazando solicitud:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Obtener amigos
app.get('/api/friends', authenticateToken, async (req, res) => {
  try {
    const friends = await db.getUserFriends(req.user.userId);
    res.json(friends);
  } catch (error) {
    console.error('Error obteniendo amigos:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Obtener biografía/timeline de un usuario
app.get('/api/timeline/:userId', authenticateToken, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId);
    const timeline = await db.getUserTimeline(userId, req.user.userId);
    res.json(timeline);
  } catch (error) {
    console.error('Error obteniendo timeline:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Listar posts pendientes para aprobación del dueño
app.get('/api/pending-posts', authenticateToken, async (req, res) => {
  try {
    const rows = await db.getPendingPostsForOwner(req.user.userId);
    res.json(rows);
  } catch (error) {
    console.error('Error obteniendo posts pendientes:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Contar posts pendientes para aprobación del dueño (para badge)
app.get('/api/pending-posts/count', authenticateToken, async (req, res) => {
  try {
    const count = await db.countPendingPostsForOwner(req.user.userId);
    res.json({ count });
  } catch (error) {
    console.error('Error contando posts pendientes:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Posts del autor pendientes en biografías ajenas
app.get('/api/my-pending-posts', authenticateToken, async (req, res) => {
  try {
    const rows = await db.getMyPendingPostsAsAuthor(req.user.userId);
    res.json(rows);
  } catch (error) {
    console.error('Error obteniendo mis posts pendientes:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Aprobar post pendiente
app.post('/api/posts/:postId/approve', authenticateToken, async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const result = await db.approvePost(postId, req.user.userId);
    if (!result.success) return res.status(404).json({ error: 'Post no encontrado o no autorizado' });

    // Notificar al autor
    try {
      // Obtener autor del post
      // Consulta rápida
      const sql = 'SELECT author_id FROM posts WHERE id = ?';
      db.db.get(sql, [postId], async (err, row) => {
        if (!err && row) {
          await db.addNotification(row.author_id, req.user.userId, 'post_verified', postId, 'Tu post fue aprobado');
        }
        return res.json({ message: 'Post aprobado' });
      });
    } catch (_) {
      return res.json({ message: 'Post aprobado' });
    }
  } catch (error) {
    console.error('Error aprobando post:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Rechazar post pendiente
app.post('/api/posts/:postId/reject', authenticateToken, async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const result = await db.rejectPost(postId, req.user.userId);
    if (!result.success) return res.status(404).json({ error: 'Post no encontrado o no autorizado' });
    res.json({ message: 'Post rechazado' });
  } catch (error) {
    console.error('Error rechazando post:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Crear post en la biografía de alguien
app.post('/api/timeline/:userId/posts', authenticateToken, async (req, res) => {
  try {
    const timelineOwnerId = parseInt(req.params.userId);
    const { title, content, event_date, event_type, mood, privacy_level } = req.body;
    
    if (!title || !content) {
      return res.status(400).json({ error: 'Título y contenido son requeridos' });
    }

    // Verificar permisos: el usuario SIEMPRE puede publicar en su propia biografía
    const isOwner = req.user.userId === timelineOwnerId;
    
    if (!isOwner) {
      // Solo si NO es su propia biografía, verificar amistad
      const areFriends = await db.areFriends(req.user.userId, timelineOwnerId);
      if (!areFriends) {
        return res.status(403).json({ error: 'Solo los amigos pueden publicar en la biografía' });
      }
    }
    const is_verified = isOwner ? 1 : 0;

    const post = await db.createPost({
      timeline_owner_id: timelineOwnerId,
      author_id: req.user.userId,
      title,
      content,
      event_date,
      event_type: event_type || 'memory',
      mood: mood || 'neutral',
      privacy_level: privacy_level || 'friends',
      is_verified
    });

    // Notificar al dueño si requiere aprobación
    if (!isOwner) {
      try {
        await db.addNotification(
          timelineOwnerId,
          req.user.userId,
          'post_added',
          post.id,
          'Nuevo post pendiente de aprobación en tu biografía'
        );
      } catch (e) {
        console.warn('No se pudo crear notificación de post pendiente:', e.message);
      }
    }

    res.status(201).json({
      message: isOwner ? 'Post publicado' : 'Post enviado y pendiente de aprobación',
      post
    });
  } catch (error) {
    console.error('Error creando post:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Actualizar un post (autor o dueño)
app.put('/api/posts/:postId', authenticateToken, async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const fields = req.body || {};
    const result = await db.updatePost(postId, req.user.userId, fields);
    if (!result.success) {
      if (result.reason === 'not_found') return res.status(404).json({ error: 'Post no encontrado' });
      if (result.reason === 'forbidden') return res.status(403).json({ error: 'No autorizado' });
      if (result.reason === 'no_fields') return res.status(400).json({ error: 'No hay campos para actualizar' });
      return res.status(400).json({ error: 'No se pudo actualizar' });
    }

    // Si requiere re-aprobación (editado por autor, no dueño), notificar al dueño
    if (result.reapprovalNeeded) {
      try {
        const post = result.post;
        await db.addNotification(
          post.timeline_owner_id,
          req.user.userId,
          'post_added',
          post.id,
          'Un post editado requiere tu aprobación'
        );
      } catch (_) { /* noop */ }
    }

    res.json({ message: 'Post actualizado', post: result.post });
  } catch (error) {
    console.error('Error actualizando post:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Eliminar post
app.delete('/api/posts/:postId', authenticateToken, async (req, res) => {
  try {
    const postId = parseInt(req.params.postId);
    const result = await db.deletePost(postId, req.user.userId);
    if (!result.success) return res.status(404).json({ error: 'Post no encontrado o no autorizado' });
    res.json({ message: 'Post eliminado correctamente' });
  } catch (error) {
    console.error('Error eliminando post:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Estadísticas generales
app.get('/api/stats', async (req, res) => {
  try {
    const stats = await db.getStats();
    res.json(stats);
  } catch (error) {
    console.error('Error obteniendo estadísticas:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Servir el frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Iniciar servidor HTTP
const server = app.listen(PORT, '0.0.0.0', () => {
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : PORT;
  console.log(`🚀 MyHistory ejecutándose en puerto ${actualPort}`);
  console.log(`📊 API disponible en http://localhost:${actualPort}/api/`);
});

// Manejo de cierre limpio
process.on('SIGINT', async () => {
  console.log('\n🔄 Cerrando MyHistory...');
  await db.close();
  server.close(() => {
    process.exit(0);
  });
});

process.on('SIGTERM', async () => {
  console.log('\n🔄 Cerrando MyHistory...');
  await db.close();
  server.close(() => {
    process.exit(0);
  });
});

module.exports = app;