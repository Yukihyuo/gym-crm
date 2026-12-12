import express from "express"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import Client from "../models/Client.js"
import Store from "../models/Store.js"
import Visit from "../models/Visit.js"
import Brand from "../models/Brand.js"
import { sendWelcomeEmail } from "../emails/email.handler.js"
import { findClientByIdentifier, registerVisit } from "../services/Access.services.js"
import { getClientsOperationalContext, describeMembership } from "../services/ClientMembership.services.js"
import Terminal from "../models/Terminal.js"
import {
  buildClientResponse,
  buildClientCreatePayload,
  createClientRegistrationFeeAssignment,
  ensureClientIsActiveOrThrow,
  ensureDerivedUsernameIsUnique,
  ensureDifferentPasswordOrThrow,
  ensureEmailUpdateIsUnique,
  ensureEmailUnique,
  ensurePasswordMatchesOrThrow,
  ensureUsernameUnique,
  getClientByIdOrThrow,
  getClientForLoginOrThrow,
  getStoreOrThrow,
  normalizeClientCreateInput,
  resolveAccessCode,
  resolveDefaultPassword,
  resolveUsername,
  sendWelcomeEmailSafely,
  validateRequiredClientFields
} from "../utils/clients.utils.js"


const router = express.Router()

const generateRandomValue = (size = 6) => crypto.randomBytes(size).toString("hex")

router.get('/sendMail', async (req, res) => {
  try {
    const client = await Client.findById("69a8cbf29cd294422dab7586")
    const brand = await Brand.findById(client.brandId)
    sendWelcomeEmail(client, brand)
    res.status(200).json("Email de bienvenida enviado")
  } catch (error) {
    console.error('Error en getProfile:', error);
    res.status(500).json({
      message: 'Error al obtener perfil del cliente',
      error: error.message
    })
  }
})

router.get('/searchSelect/:search', async (req, res) => {
  const { search } = req.params;
  const { brandid } = req.headers;

  try {
    if (!brandid) {
      return res.status(400).json({ message: 'El header brandId es requerido' });
    }

    const searchRegex = new RegExp(search, 'i');

    const clients = await Client.find({
      brandId: brandid,
      $or: [
        { _id: searchRegex }, // Al ser String, ahora puedes usar Regex aquí también
        { username: searchRegex },
        { 'profile.names': searchRegex },
        { 'profile.lastNames': searchRegex },
        { 'profile.phone': searchRegex }
      ]
    })
      .select('_id username profile')
      .limit(15) 
      .sort({ 'profile.names': 1 })
      .lean();

    const context = await getClientsOperationalContext(clients.map((client) => client._id));

    const formattedClients = clients.map(client => ({
      value: client._id, // Tu ID de "portabilidad"
      label: `${client.profile?.names || ''} ${client.profile?.lastNames || ''}`.trim() || client.username,
      // Metadata para distinguir homónimos y ver si el socio está al corriente
      subtitle: [
        client.profile?.phone || 'Sin teléfono',
        `@${client.username}`,
        describeMembership(context[client._id].membership)
      ].join(' · ')
    }));

    res.status(200).json(formattedClients);
  } catch (error) {
    console.error('Error en searchSelect:', error);
    res.status(500).json({ message: 'Error al buscar clientes' });
  }
});

// Create - Crear nuevo cliente
router.post('/create', async (req, res) => {
  try {
    const {
      storeId,
      profile,
      requestedUsername,
      normalizedEmail,
      normalizedAccessCode,
      normalizedPhone
    } = normalizeClientCreateInput(req.body)

    validateRequiredClientFields({ storeId, profile })

    const store = await getStoreOrThrow(storeId)
    await ensureEmailUnique(normalizedEmail)

    const username = resolveUsername({ requestedUsername, normalizedEmail })
    await ensureUsernameUnique(username)

    const accessCode = await resolveAccessCode({
      normalizedAccessCode,
      brandId: store.brandId,
      generateRandomValue
    })

    const defaultPassword = resolveDefaultPassword({
      username,
      normalizedEmail,
      normalizedAccessCode,
      generateRandomValue
    })

    // Generar contraseña hasheada de acuerdo a la regla de creación
    const hashedPassword = await bcrypt.hash(defaultPassword, 10);

    // Crear el nuevo cliente
    const newClient = new Client(
      buildClientCreatePayload({
        store,
        username,
        accessCode,
        normalizedEmail,
        normalizedPhone,
        profile,
        hashedPassword
      })
    )

    await newClient.save();

    try {
      await createClientRegistrationFeeAssignment({
        clientId: newClient._id,
        storeId: store._id,
        brandId: store.brandId
      })
    } catch (assignmentError) {
      // Evita cliente huérfano si falla la cuota de inscripción.
      await Client.findByIdAndDelete(newClient._id)
      throw assignmentError
    }

    const welcomeEmailSent = await sendWelcomeEmailSafely({
      client: newClient,
      brandId: store.brandId,
      normalizedEmail,
      defaultPassword
    })

    res.status(201).json({
      message: 'Cliente creado exitosamente',
      welcomeEmailSent,
      client: {
        ...buildClientResponse(newClient)
      },
      credentials: {
        username: username,
        defaultPassword,
        message: 'El cliente debe cambiar su contraseña en el primer login'
      }
    });

  } catch (error) {
    console.error('Error en create:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        message: error.message,
        error: error.message
      })
    }

    res.status(500).json({
      message: 'Error al crear cliente',
      error: error.message
    });
  }
});

// ===================== Endpoints de inicio de sesión de cliente =====================
// Login - Iniciar sesión de cliente
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    // Validar campos
    if (!username || !password) {
      return res.status(400).json({
        message: 'Username/email y contraseña son requeridos'
      });
    }

    const client = await getClientForLoginOrThrow(username)
    ensureClientIsActiveOrThrow(client)
    await ensurePasswordMatchesOrThrow({
      plainPassword: password,
      hashedPassword: client.password,
      invalidMessage: 'Credenciales inválidas'
    })

    const token = jwt.sign(
      {
        userId: client._id,
        username: client.username,
        email: client.email,
      },
      process.env.jwtSecret || 'client-login-dev-secret',
      { expiresIn: '120d' }
    );

    res.status(200).json({
      message: 'Login exitoso',
      token,
      client: buildClientResponse(client)
    });

  } catch (error) {
    console.error('Error en login:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        message: error.message,
        error: error.message
      })
    }

    res.status(500).json({
      message: 'Error al iniciar sesión',
      error: error.message
    });
  }
});

// ===================== Endpoints de gestión de clientes =====================

// GetAll - Obtener todos los clientes
router.get('/getAll', async (req, res) => {
  try {
    const clients = await Client.find().select('-password');

    res.status(200).json({
      message: 'Clientes obtenidos exitosamente',
      count: clients.length,
      clients: clients
    });

  } catch (error) {
    console.error('Error en getAll:', error);
    res.status(500).json({
      message: 'Error al obtener clientes',
      error: error.message
    });
  }
});

// GetByBrand - Obtener clientes de una marca
router.get('/brand/:brandId', async (req, res) => {
  try {
    const { brandId } = req.params;

    const clients = await Client.find({ brandId }).select('-password').sort({ createdAt: -1 }).lean();
    const context = await getClientsOperationalContext(clients.map((client) => client._id));

    res.status(200).json({
      message: 'Clientes de la marca obtenidos exitosamente',
      brandId: brandId,
      count: clients.length,
      clients: clients.map((client) => ({ ...client, ...context[client._id] }))
    });

  } catch (error) {
    console.error('Error en getByBrand:', error);
    res.status(500).json({
      message: 'Error al obtener clientes de la marca',
      error: error.message
    });
  }
});

// GetByStore - Obtener clientes de una tienda
router.get('/store/:storeId', async (req, res) => {
  try {
    const { storeId } = req.params;

    // Buscar la tienda
    const store = await Store.findById(storeId);

    if (!store) {
      return res.status(404).json({
        message: 'Tienda no encontrada'
      });
    }

    // Obtener clientes registrados en esta tienda
    const clients = await Client.find({ storeId }).select('-password').sort({ createdAt: -1 });

    res.status(200).json({
      message: 'Clientes de la tienda obtenidos exitosamente',
      storeId: storeId,
      storeName: store.name,
      brandId: store.brandId,
      count: clients.length,
      clients: clients
    });

  } catch (error) {
    console.error('Error en getByStore:', error);
    res.status(500).json({
      message: 'Error al obtener clientes de la tienda',
      error: error.message
    });
  }
});

// GetById - Obtener un cliente por ID
router.get('/getById/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const client = await Client.findById(id).select('-password');

    if (!client) {
      return res.status(404).json({
        message: 'Cliente no encontrado'
      });
    }

    res.status(200).json({
      message: 'Cliente obtenido exitosamente',
      client: client
    });

  } catch (error) {
    console.error('Error en getById:', error);
    res.status(500).json({
      message: 'Error al obtener cliente',
      error: error.message
    });
  }
});

// Update - Actualizar un cliente
router.put('/update/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { email, profile, status } = req.body;

    const client = await getClientByIdOrThrow(id)

    // Actualizar email y username si se cambia el email
    if (email && email !== client.email) {
      await ensureEmailUpdateIsUnique({ email, id })

      const newUsername = email.split('@')[0];

      await ensureDerivedUsernameIsUnique({ username: newUsername, id })

      client.email = email;
      client.username = newUsername;
    }

    // Actualizar perfil
    if (profile) {
      if (profile.names) client.profile.names = profile.names;
      if (profile.lastNames) client.profile.lastNames = profile.lastNames;
      if (profile.phone !== undefined) client.profile.phone = profile.phone;
    }

    // Actualizar estado
    if (status !== undefined) client.status = status;

    await client.save();

    res.status(200).json({
      message: 'Cliente actualizado exitosamente',
      client: buildClientResponse(client)
    });

  } catch (error) {
    console.error('Error en update:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        message: error.message,
        error: error.message
      })
    }

    res.status(500).json({
      message: 'Error al actualizar cliente',
      error: error.message
    });
  }
});

// Set fingerprint finger - registrar qué dedo se capturó (metadato del enroll).
router.patch('/fingerprint/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { finger } = req.body;

    const client = await getClientByIdOrThrow(id);
    client.fingerprintFinger = typeof finger === 'string' && finger.trim() ? finger.trim() : null;

    await client.save();

    res.status(200).json({
      message: 'Dedo de huella actualizado',
      client: buildClientResponse(client)
    });
  } catch (error) {
    console.error('Error en fingerprint:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message, error: error.message })
    }

    res.status(500).json({
      message: 'Error al actualizar el dedo de huella',
      error: error.message
    });
  }
});

// Delete fingerprint - quitar la huella del cliente (con confirmación en el front).
router.delete('/fingerprint/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const client = await getClientByIdOrThrow(id);
    client.fingerprint = null;
    client.fingerprintUpdatedAt = null;
    client.fingerprintFinger = null;

    await client.save();

    res.status(200).json({
      message: 'Huella eliminada exitosamente',
      client: buildClientResponse(client)
    });
  } catch (error) {
    console.error('Error en delete fingerprint:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message, error: error.message })
    }

    res.status(500).json({
      message: 'Error al eliminar la huella',
      error: error.message
    });
  }
});

// Delete - Eliminar un cliente
router.delete('/delete/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const client = await Client.findByIdAndDelete(id);

    if (!client) {
      return res.status(404).json({
        message: 'Cliente no encontrado'
      });
    }

    res.status(200).json({
      message: 'Cliente eliminado exitosamente',
      client: {
        id: client._id,
        username: client.username,
        email: client.email
      }
    });

  } catch (error) {
    console.error('Error en delete:', error);
    res.status(500).json({
      message: 'Error al eliminar cliente',
      error: error.message
    });
  }
});

// ChangePassword - Cambiar contraseña
router.post('/changePassword', async (req, res) => {
  try {
    const { clientId, currentPassword, newPassword } = req.body;

    // Validar campos
    if (!clientId || !currentPassword || !newPassword) {
      return res.status(400).json({
        message: 'Todos los campos son requeridos'
      });
    }

    // Validar longitud de la nueva contraseña
    if (newPassword.length < 6) {
      return res.status(400).json({
        message: 'La nueva contraseña debe tener al menos 6 caracteres'
      });
    }

    const client = await getClientByIdOrThrow(clientId)
    ensureClientIsActiveOrThrow(client)
    await ensurePasswordMatchesOrThrow({
      plainPassword: currentPassword,
      hashedPassword: client.password,
      invalidMessage: 'Contraseña actual incorrecta'
    })
    await ensureDifferentPasswordOrThrow({
      newPassword,
      hashedPassword: client.password
    })

    // Hashear la nueva contraseña
    const hashedNewPassword = await bcrypt.hash(newPassword, 10);

    // Actualizar contraseña
    client.password = hashedNewPassword;
    await client.save();

    res.status(200).json({
      message: 'Contraseña actualizada exitosamente'
    });

  } catch (error) {
    console.error('Error en changePassword:', error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        message: error.message,
        error: error.message
      })
    }

    res.status(500).json({
      message: 'Error al cambiar contraseña',
      error: error.message
    });
  }
});

router.get('/assistance/:clientId', async (req, res) => {
  try {
    const { clientId } = req.params;

    const visits = await Visit.find({ clientId })

    res.status(200).json({
      message: 'Asistencias del cliente obtenidas exitosamente.',
      clientId,
      count: visits.length,
      visits
    });
  }
  catch (error) {
    console.error('Error en getAssistance:', error);
    res.status(500).json({
      message: 'Error al obtener asistencias del cliente',
      error: error.message
    })
  }

})

router.post('/login-qr', async (req, res) => {
  try {
    const { qrData } = req.body;

    if (!qrData) {
      return res.status(400).json({
        message: 'qrData es requerido'
      })
    }

    const client = await findClientByIdentifier(qrData)

    if (!client) {
      return res.status(404).json({
        message: 'Cliente no encontrado'
      });
    }

    const result = await registerVisit(client, 'qr')
    return res.status(result.status).json(result.payload)

  } catch (error) {
    console.error('Error en login-qr:', error);
    res.status(500).json({
      message: 'Error al iniciar sesión con QR',
      error: error.message
    });
  }
})

router.post('/login-qr-contact', async (req, res) => {
  try {
    const { email, phone } = req.body
    const identifier = email || phone

    if (!identifier) {
      return res.status(400).json({
        message: 'Debe enviar email o phone'
      })
    }
    console.log(identifier)
    const client = await findClientByIdentifier(identifier)

    if (!client) {
      return res.status(404).json({
        message: 'Cliente no encontrado'
      })
    }

    const result = await registerVisit(client, 'manual')
    return res.status(result.status).json(result.payload)
  } catch (error) {
    console.error('Error en login-qr-contact:', error)
    res.status(500).json({
      message: 'Error al iniciar sesión con email o phone',
      error: error.message
    })
  }
})

router.get('/get-finger-prints/:terminalId', async (req, res) => {
  const { terminalId } = req.params
  try {
    const terminal = await Terminal.findById(terminalId).select('storeId').lean()
    if (!terminal) {
      return res.status(404).json({
        message: 'Terminal no encontrada'
      })
    }

    const store = await Store.findById(terminal.storeId).select('brandId').lean()
    if (!store) {
      return res.status(404).json({
        message: 'Tienda no encontrada'
      })
    }

    const clients = await Client.find({ brandId: store.brandId, fingerprint: { $ne: null } })
      .select('_id fingerprint')
      .lean()

    if (!clients || clients.length === 0) {
      return res.status(404).json({
        message: 'Clientes con huella registrada no encontrados'
      })
    }

    const clientsMap = clients.map(client => (
      {
        key: client._id,
        value: client.fingerprint
      }
    ))

    res.status(200).json({
      message: 'Clientes con huella registrada obtenidos exitosamente',
      count: clientsMap.length,
      clients: clientsMap
    })

  }catch (error) {
    console.error('Error en getByFingerprint:', error)
    res.status(500).json({
      message: 'Error al obtener cliente por huella',
      error: error.message
    })
  }
})

export const routeConfig = { path: "/v1/clients", router }