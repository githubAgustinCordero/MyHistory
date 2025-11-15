const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Ruta de la base de datos
const DB_PATH = path.join(__dirname, 'myhistory.db');

class Database {
  constructor() {
    this.db = null;
    this.init();
  }

  // Inicializar la base de datos
  init() {
    this.db = new sqlite3.Database(DB_PATH, (err) => {
      if (err) {
        console.error('❌ Error conectando a SQLite:', err.message);
      } else {
        console.log('✅ Conectado a la base de datos SQLite - MyHistory');
        this.createTables();
      }
    });
  }

  // Crear las tablas necesarias
  createTables() {
    const createUsersTable = `
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        full_name TEXT NOT NULL,
        bio TEXT,
        profile_image TEXT DEFAULT 'default-avatar.png',
        birth_date DATE,
        location TEXT,
        privacy_level TEXT DEFAULT 'friends_only',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_active DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `;

    const createFriendshipsTable = `
      CREATE TABLE IF NOT EXISTS friendships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        friend_id INTEGER NOT NULL,
        status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'blocked')),
        requested_by INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        accepted_at DATETIME,
        FOREIGN KEY (user_id) REFERENCES users (id),
        FOREIGN KEY (friend_id) REFERENCES users (id),
        FOREIGN KEY (requested_by) REFERENCES users (id),
        UNIQUE(user_id, friend_id)
      )
    `;

    const createPostsTable = `
      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timeline_owner_id INTEGER NOT NULL,
        author_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        event_date DATE,
        event_type TEXT DEFAULT 'memory' CHECK(event_type IN ('memory', 'achievement', 'funny', 'dramatic', 'milestone', 'other')),
        mood TEXT DEFAULT 'neutral' CHECK(mood IN ('happy', 'sad', 'funny', 'excited', 'nostalgic', 'proud', 'neutral')),
        privacy_level TEXT DEFAULT 'friends' CHECK(privacy_level IN ('public', 'friends', 'private')),
        is_edited BOOLEAN DEFAULT FALSE,
        is_verified BOOLEAN DEFAULT FALSE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (timeline_owner_id) REFERENCES users (id),
        FOREIGN KEY (author_id) REFERENCES users (id)
      )
    `;

    const createPostLikesTable = `
      CREATE TABLE IF NOT EXISTS post_likes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        reaction_type TEXT DEFAULT 'like' CHECK(reaction_type IN ('like', 'love', 'laugh', 'cry', 'angry')),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id),
        UNIQUE(post_id, user_id)
      )
    `;

    const createCommentsTable = `
      CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        parent_comment_id INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id),
        FOREIGN KEY (parent_comment_id) REFERENCES comments (id)
      )
    `;

    const createNotificationsTable = `
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        from_user_id INTEGER NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('friend_request', 'post_added', 'post_liked', 'comment_added', 'post_verified')),
        reference_id INTEGER,
        message TEXT NOT NULL,
        is_read BOOLEAN DEFAULT FALSE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (id),
        FOREIGN KEY (from_user_id) REFERENCES users (id)
      )
    `;

    // Ejecutar creación de tablas
    this.db.serialize(() => {
      this.db.run(createUsersTable, (err) => {
        if (err) console.error('❌ Error creando tabla users:', err.message);
        else console.log('✅ Tabla users creada/verificada');
      });

      this.db.run(createFriendshipsTable, (err) => {
        if (err) console.error('❌ Error creando tabla friendships:', err.message);
        else console.log('✅ Tabla friendships creada/verificada');
      });

      this.db.run(createPostsTable, (err) => {
        if (err) console.error('❌ Error creando tabla posts:', err.message);
        else console.log('✅ Tabla posts creada/verificada');
      });

      this.db.run(createPostLikesTable, (err) => {
        if (err) console.error('❌ Error creando tabla post_likes:', err.message);
        else console.log('✅ Tabla post_likes creada/verificada');
      });

      this.db.run(createCommentsTable, (err) => {
        if (err) console.error('❌ Error creando tabla comments:', err.message);
        else console.log('✅ Tabla comments creada/verificada');
      });

      this.db.run(createNotificationsTable, (err) => {
        if (err) console.error('❌ Error creando tabla notifications:', err.message);
        else console.log('✅ Tabla notifications creada/verificada');
      });
    });
  }

  // ===== MÉTODOS PARA USUARIOS =====

  // Crear usuario
  createUser(userData) {
    return new Promise((resolve, reject) => {
      const { username, email, password, full_name, bio, birth_date, location } = userData;
      const sql = `
        INSERT INTO users (username, email, password, full_name, bio, birth_date, location) 
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `;
      
      this.db.run(sql, [username, email, password, full_name, bio, birth_date, location], (err) => {
        if (err) {
          reject(err);
        } else {
          this.db.get('SELECT last_insert_rowid() as id', [], (err, row) => {
            if (err) {
              reject(err);
            } else {
              resolve({
                id: row.id,
                username,
                email,
                full_name,
                bio,
                birth_date,
                location,
                created_at: new Date().toISOString()
              });
            }
          });
        }
      });
    });
  }

  // Buscar usuario por email o username
  findUser(emailOrUsername) {
    return new Promise((resolve, reject) => {
      const sql = 'SELECT * FROM users WHERE email = ? OR username = ?';
      this.db.get(sql, [emailOrUsername, emailOrUsername], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  // Buscar usuario por ID
  findUserById(id) {
    return new Promise((resolve, reject) => {
      const sql = 'SELECT id, username, email, full_name, bio, birth_date, location, profile_image, created_at, last_active FROM users WHERE id = ?';
      this.db.get(sql, [id], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  // Buscar usuarios para agregar como amigos
  searchUsers(searchTerm, currentUserId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT u.id, u.username, u.full_name, u.profile_image,
               f.status as friendship_status
        FROM users u
        LEFT JOIN friendships f ON (
          (f.user_id = ? AND f.friend_id = u.id) OR
          (f.friend_id = ? AND f.user_id = u.id)
        )
        WHERE (u.username LIKE ? OR u.full_name LIKE ?) 
        AND u.id != ?
        LIMIT 20
      `;
      
      const searchPattern = `%${searchTerm}%`;
      this.db.all(sql, [currentUserId, currentUserId, searchPattern, searchPattern, currentUserId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // ===== MÉTODOS PARA AMISTADES =====

  // Enviar solicitud de amistad
  sendFriendRequest(userId, friendId) {
    return new Promise((resolve, reject) => {
      const sql = 'INSERT INTO friendships (user_id, friend_id, requested_by) VALUES (?, ?, ?)';
      this.db.run(sql, [userId, friendId, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Obtener solicitudes de amistad pendientes recibidas
  getPendingFriendRequests(userId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT u.id, u.username, u.full_name, u.profile_image, f.created_at as request_date
        FROM friendships f
        JOIN users u ON u.id = f.user_id
        WHERE f.friend_id = ? AND f.status = 'pending'
        ORDER BY f.created_at DESC
      `;
      this.db.all(sql, [userId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // Aceptar solicitud de amistad
  acceptFriendRequest(userId, friendId) {
    return new Promise((resolve, reject) => {
      const sql = `
        UPDATE friendships 
        SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP 
        WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) 
        AND status = 'pending'
      `;
      this.db.run(sql, [userId, friendId, friendId, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Rechazar solicitud de amistad
  rejectFriendRequest(userId, friendId) {
    return new Promise((resolve, reject) => {
      const sql = `
        DELETE FROM friendships 
        WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)) 
        AND status = 'pending'
      `;
      this.db.run(sql, [userId, friendId, friendId, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Obtener amigos de un usuario
  getUserFriends(userId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT u.id, u.username, u.full_name, u.profile_image, f.created_at as friends_since
        FROM friendships f
        JOIN users u ON (
          CASE 
            WHEN f.user_id = ? THEN u.id = f.friend_id 
            ELSE u.id = f.user_id 
          END
        )
        WHERE (f.user_id = ? OR f.friend_id = ?) AND f.status = 'accepted'
        ORDER BY u.full_name
      `;
      this.db.all(sql, [userId, userId, userId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // ===== MÉTODOS PARA POSTS =====

  // Crear post en la biografía de alguien
  createPost(postData) {
    return new Promise((resolve, reject) => {
      const { timeline_owner_id, author_id, title, content, event_date, event_type, mood, privacy_level, is_verified } = postData;
      const sql = `
        INSERT INTO posts (timeline_owner_id, author_id, title, content, event_date, event_type, mood, privacy_level, is_verified) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      
      this.db.run(sql, [timeline_owner_id, author_id, title, content, event_date, event_type, mood, privacy_level, is_verified ? 1 : 0], (err) => {
        if (err) {
          reject(err);
        } else {
          this.db.get('SELECT last_insert_rowid() as id', [], (err, row) => {
            if (err) {
              reject(err);
            } else {
              resolve({
                id: row.id,
                ...postData,
                created_at: new Date().toISOString()
              });
            }
          });
        }
      });
    });
  }

  // Obtener posts de la biografía de un usuario
  getUserTimeline(userId, viewerId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT p.*, 
               author.username as author_username, 
               author.full_name as author_name, 
               author.profile_image as author_image,
               COUNT(pl.id) as likes_count
        FROM posts p
        JOIN users author ON p.author_id = author.id
        LEFT JOIN post_likes pl ON p.id = pl.post_id
        WHERE p.timeline_owner_id = ? 
        AND p.is_verified = 1
        AND (
          p.privacy_level = 'public' 
          OR p.author_id = ?
          OR p.timeline_owner_id = ?
          OR (p.privacy_level = 'friends' AND EXISTS (
            SELECT 1 FROM friendships f 
            WHERE ((f.user_id = ? AND f.friend_id = p.timeline_owner_id) 
                OR (f.user_id = p.timeline_owner_id AND f.friend_id = ?)) 
            AND f.status = 'accepted'
          ))
        )
        GROUP BY p.id
        ORDER BY p.event_date DESC, p.created_at DESC
      `;
      this.db.all(sql, [userId, viewerId, viewerId, viewerId, viewerId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // ¿Son amigos aceptados?
  areFriends(userId, friendId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT 1 FROM friendships 
        WHERE ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))
          AND status = 'accepted'
        LIMIT 1
      `;
      this.db.get(sql, [userId, friendId, friendId, userId], (err, row) => {
        if (err) return reject(err);
        resolve(!!row);
      });
    });
  }

  // Posts pendientes para aprobación del dueño de la biografía
  getPendingPostsForOwner(ownerId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT p.id, p.title, p.content, p.event_date, p.created_at,
               u.id as author_id, u.full_name as author_name, u.username as author_username, u.profile_image as author_image
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE p.timeline_owner_id = ? AND p.is_verified = 0
        ORDER BY p.created_at DESC
      `;
      this.db.all(sql, [ownerId], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // Posts creados por el usuario que están pendientes en biografías de otros
  getMyPendingPostsAsAuthor(authorId) {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT p.id, p.title, p.content, p.event_date, p.created_at,
               owner.id as owner_id, owner.full_name as owner_name, owner.username as owner_username, owner.profile_image as owner_image
        FROM posts p
        JOIN users owner ON owner.id = p.timeline_owner_id
        WHERE p.author_id = ? AND p.is_verified = 0
        ORDER BY p.created_at DESC
      `;
      this.db.all(sql, [authorId], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // Contar posts pendientes para el dueño
  countPendingPostsForOwner(ownerId) {
    return new Promise((resolve, reject) => {
      const sql = 'SELECT COUNT(*) as count FROM posts WHERE timeline_owner_id = ? AND is_verified = 0';
      this.db.get(sql, [ownerId], (err, row) => {
        if (err) reject(err);
        else resolve(row.count || 0);
      });
    });
  }

  // Aprobar post pendiente
  approvePost(postId, ownerId) {
    return new Promise((resolve, reject) => {
      const sql = `UPDATE posts SET is_verified = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND timeline_owner_id = ?`;
      this.db.run(sql, [postId, ownerId], function(err) {
        if (err) return reject(err);
        resolve({ success: this.changes > 0 });
      });
    });
  }

  // Rechazar (eliminar) post pendiente
  rejectPost(postId, ownerId) {
    return new Promise((resolve, reject) => {
      const sql = `DELETE FROM posts WHERE id = ? AND timeline_owner_id = ? AND is_verified = 0`;
      this.db.run(sql, [postId, ownerId], function(err) {
        if (err) return reject(err);
        resolve({ success: this.changes > 0 });
      });
    });
  }

  // Crear notificación simple
  addNotification(user_id, from_user_id, type, reference_id, message) {
    return new Promise((resolve, reject) => {
      const sql = `INSERT INTO notifications (user_id, from_user_id, type, reference_id, message) VALUES (?, ?, ?, ?, ?)`;
      this.db.run(sql, [user_id, from_user_id, type, reference_id, message], function(err) {
        if (err) return reject(err);
        resolve({ id: this.lastID });
      });
    });
  }

  // Eliminar post
  deletePost(postId, userId) {
    return new Promise((resolve, reject) => {
      const sql = 'DELETE FROM posts WHERE id = ? AND (author_id = ? OR timeline_owner_id = ?)';
      this.db.run(sql, [postId, userId, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Obtener un post por ID
  getPostById(postId) {
    return new Promise((resolve, reject) => {
      const sql = 'SELECT * FROM posts WHERE id = ?';
      this.db.get(sql, [postId], (err, row) => {
        if (err) return reject(err);
        resolve(row);
      });
    });
  }

  // Actualizar un post (si el editor es autor o dueño del timeline)
  updatePost(postId, editorId, fields) {
    return new Promise(async (resolve, reject) => {
      try {
        const post = await this.getPostById(postId);
        if (!post) return resolve({ success: false, reason: 'not_found' });

        // Autorización: autor o dueño del timeline
        const isOwner = editorId === post.timeline_owner_id;
        const isAuthor = editorId === post.author_id;
        if (!isOwner && !isAuthor) return resolve({ success: false, reason: 'forbidden' });

        // Campos permitidos para actualización
        const allowed = ['title', 'content', 'event_date', 'event_type', 'mood', 'privacy_level'];
        const updates = [];
        const params = [];
        for (const key of allowed) {
          if (Object.prototype.hasOwnProperty.call(fields, key)) {
            updates.push(`${key} = ?`);
            params.push(fields[key]);
          }
        }

        // Si no hay campos, nada que hacer
        if (updates.length === 0) return resolve({ success: false, reason: 'no_fields' });

        // Si el editor no es el dueño, requiere re-aprobación
        if (!isOwner) {
          updates.push('is_verified = 0');
        } else {
          // Si edita el dueño, marcamos como verificado
          updates.push('is_verified = 1');
        }

        // Marcar como editado y actualizar timestamp
        updates.push('is_edited = 1');
        updates.push('updated_at = CURRENT_TIMESTAMP');

        const sql = `UPDATE posts SET ${updates.join(', ')} WHERE id = ?`;
        params.push(postId);

        this.db.run(sql, params, async (err) => {
          if (err) return reject(err);
          // Devolver el post actualizado
          const updated = await this.getPostById(postId);
          resolve({ success: true, post: updated, reapprovalNeeded: !isOwner, isOwner });
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  // ===== MÉTODOS GENERALES =====

  // Contar usuarios totales
  countUsers() {
    return new Promise((resolve, reject) => {
      const sql = 'SELECT COUNT(*) as count FROM users';
      this.db.get(sql, [], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row.count);
        }
      });
    });
  }

  // Estadísticas generales
  getStats() {
    return new Promise((resolve, reject) => {
      const sql = `
        SELECT 
          (SELECT COUNT(*) FROM users) as total_users,
          (SELECT COUNT(*) FROM posts) as total_posts,
          (SELECT COUNT(*) FROM friendships WHERE status = 'accepted') / 2 as total_friendships,
          (SELECT COUNT(*) FROM post_likes) as total_likes
      `;
      this.db.get(sql, [], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  // Actualizar perfil de usuario
  updateUserProfile(userId, profileData) {
    return new Promise((resolve, reject) => {
      const { full_name, email, birth_date, location, bio } = profileData;
      const sql = `
        UPDATE users 
        SET full_name = ?, email = ?, birth_date = ?, location = ?, bio = ?
        WHERE id = ?
      `;
      this.db.run(sql, [full_name, email, birth_date, location, bio, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Actualizar foto de perfil
  updateProfileImage(userId, imagePath) {
    return new Promise((resolve, reject) => {
      const sql = 'UPDATE users SET profile_image = ? WHERE id = ?';
      this.db.run(sql, [imagePath, userId], (err) => {
        if (err) {
          reject(err);
        } else {
          resolve({ success: true });
        }
      });
    });
  }

  // Cerrar conexión a la base de datos
  close() {
    return new Promise((resolve) => {
      this.db.close((err) => {
        if (err) {
          console.error('❌ Error cerrando base de datos:', err.message);
        } else {
          console.log('✅ Conexión a base de datos cerrada');
        }
        resolve();
      });
    });
  }
}

module.exports = Database;