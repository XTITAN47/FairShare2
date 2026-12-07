const User = require('../models/User');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const isValidPassword = (value) => isNonEmptyString(value) && value.length >= 8;

const normalizePhone = (value) => value.trim().replace(/[\s-]/g, '');

const isValidUserId =(value) => mongoose.Types.ObjectId.isValid(value);

const signToken = (userId) => jwt.sign(
    { user: { id: userId } },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
);

// Register a new user
exports.registerUser = async (req, res) => {
    try {
        const { name, email, phone, password } = req.body;

        if (![name, email, phone].every(isNonEmptyString) || !isValidPassword(password)) {
            return res.status(400).json({
                message: 'Name, email, phone, and a password of at least 8 characters are required'
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const normalizedPhone = normalizePhone(phone);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Please enter a valid email address' });
        }
        if (!/^\+?\d{7,15}$/.test(normalizedPhone)) {
            return res.status(400).json({ message: 'Please enter a valid phone number' });
        }
        if (name.trim().length > 60 || password.length > 128) {
            return res.status(400).json({ message: 'Name or password is too long' });
        }

        // Check if user already exists with the same email
        let userByEmail = await User.findOne({ email: normalizedEmail }).select('_id').lean();
        if (userByEmail) {
            return res.status(400).json({ message: 'User with this email already exists' });
        }

        // Check if user already exists with the same phone
        let userByPhone = await User.findOne({ phone: normalizedPhone }).select('_id').lean();
        if (userByPhone) {
            return res.status(400).json({ message: 'User with this phone number already exists' });
        }

        // Create new user
        const user = new User({
            name: name.trim(),
            email: normalizedEmail,
            phone: normalizedPhone,
            password
        });

        // Hash password
        user.password = await bcrypt.hash(password, 10);

        // Save user to database
        await user.save();

        // Create JWT token
        res.json({
            _id: user.id,
            name: user.name,
            email: user.email,
            token: signToken(user.id)
        });
    } catch (err) {
        console.error(err.message);
        if (err.code === 11000) {
            return res.status(400).json({ message: 'A user with this email or phone number already exists' });
        }
        res.status(500).json({ message: 'Server error' });
    }
};

// Login user
exports.loginUser = async (req, res) => {
    try {
        const { email, phone, password } = req.body;

        if ((!isNonEmptyString(email) && !isNonEmptyString(phone)) || !isNonEmptyString(password)) {
            return res.status(400).json({ message: 'Email or phone number and password are required' });
        }

        // Check if user exists by email or phone
        let user;
        if (isNonEmptyString(email)) {
            user = await User.findOne({ email: email.trim().toLowerCase() })
                .select('_id name email password')
                .lean();
        } else if (phone) {
            // Older accounts may have been stored with spaces or dashes.
            user = await User.findOne({ phone: { $in: [normalizePhone(phone), phone.trim()] } })
                .select('_id name email password')
                .lean();
        }

        if (!user) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        // Check password
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        // Create JWT token
        res.json({
            _id: user._id,
            name: user.name,
            email: user.email,
            token: signToken(user._id)
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get user profile
exports.getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('-password');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json(user);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get all users (admin only)
exports.getAllUsers = async (req, res) => {
    try {
        const requester = await User.findById(req.user.id).select('role').lean();
        if (!requester || requester.role !== 'admin') {
            return res.status(403).json({ message: 'Admin access required' });
        }
        const users = await User.find().select('name email phone role createdAt').lean();
        res.json(users);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Get another user's public profile (name + payment QR).
// Only visible to people who share a group with them.
exports.getUserById = async (req, res) => {
    try {
        if (!isValidUserId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid user ID' });
        }

        if (req.params.id !== req.user.id) {
            const Group = require('../models/Group');
            const sharesGroup = await Group.exists({
                $and: [{ 'members.user': req.user.id }, { 'members.user': req.params.id }]
            });
            if (!sharesGroup) {
                return res.status(404).json({ message: 'User not found' });
            }
        }

        const user = await User.findById(req.params.id).select('name paymentQRCode').lean();
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (user.paymentQRCode && !user.paymentQRCode.startsWith('http')) {
            const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
            user.paymentQRCode = `${baseUrl}${user.paymentQRCode}`;
        }

        res.json(user);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Update user profile
exports.updateProfile = async (req, res) => {
    try {
        const { name } = req.body;

        if (!isNonEmptyString(name)) {
            return res.status(400).json({ message: 'A non-empty name is required' });
        }

        const normalizedName = name.trim();

        // Build update object
        const updateFields = { name: normalizedName };

        // Email and phone updates are not allowed as per requirement

        // Update user
        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { $set: updateFields },
            { new: true }
        ).select('-password');

        if (!updatedUser) {
            return res.status(404).json({ message: 'User not found' });
        }

        // If name is updated, update name in all groups where user is a member
        {
            const Group = require('../models/Group');
            await Group.updateMany(
                { 'members.user': req.user.id },
                { $set: { 'members.$.name': normalizedName } }
            );

            // Also update name in pending invitations (both sent and received)
            await Group.updateMany(
                { 'invitations.user': req.user.id },
                { $set: { 'invitations.$.name': normalizedName } }
            );
        }

        res.json(updatedUser);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Change password
exports.changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!isNonEmptyString(currentPassword) || !isValidPassword(newPassword)) {
            return res.status(400).json({
                message: 'Current password and a new password of at least 8 characters are required'
            });
        }

        // Find user
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Verify current password
        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Current password is incorrect' });
        }

        // Hash new password
        user.password = await bcrypt.hash(newPassword, 10);

        // Save user with new password
        await user.save();

        res.json({ message: 'Password updated successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Upload payment QR code
exports.uploadQRCode = async (req, res) => {
    try {
        // Check if file was uploaded
        if (!req.file) {
            return res.status(400).json({ message: 'No file uploaded' });
        }

        // Import cloudinary config
        const { cloudinary } = require('../config/cloudinary');

        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Create a data URI for the image
        const fileStr = req.file.buffer.toString('base64');
        const fileType = req.file.mimetype;
        const dataURI = `data:${fileType};base64,${fileStr}`;

        // Upload to Cloudinary with user ID in folder path for organization
        const uploadResult = await cloudinary.uploader.upload(dataURI, {
            folder: 'fairshare/qrcodes',
            public_id: `user_${req.user.id}_${Date.now()}`,
            overwrite: true
        });

        // Update user's QR code field with Cloudinary URL
        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            {
                $set: {
                    paymentQRCode: uploadResult.secure_url,
                    cloudinaryPublicId: uploadResult.public_id
                }
            },
            { new: true }
        ).select('-password');

        res.json(updatedUser);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};

// Delete payment QR code
exports.deleteQRCode = async (req, res) => {
    try {
        // Get the current user to check for Cloudinary public ID
        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // If there's a Cloudinary public ID, delete the image from Cloudinary
        if (user.cloudinaryPublicId) {
            // Import cloudinary config
            const { cloudinary } = require('../config/cloudinary');
            await cloudinary.uploader.destroy(user.cloudinaryPublicId);
        }

        // Update user to remove QR code and Cloudinary ID
        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { $set: { paymentQRCode: '', cloudinaryPublicId: '' } },
            { new: true }
        ).select('-password');

        res.json(updatedUser);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server error' });
    }
};