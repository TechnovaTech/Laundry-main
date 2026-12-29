import mongoose from 'mongoose'

const HubSchema = new mongoose.Schema({
  name: { type: String, required: true },
  address: {
    street: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: [{ type: String, required: true }]
  },
  pincodes: [{ type: String, required: true }],
  // Where the captain actually drives back to after a pickup. Set from the
  // admin panel. A hub with no coordinates still works exactly as before: the
  // partner app falls back to searching its typed address.
  latitude: { type: Number },
  longitude: { type: Number },
  contactPerson: { type: String },
  contactNumber: { type: String },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
})

export default mongoose.models.Hub || mongoose.model('Hub', HubSchema)
