import { NextRequest, NextResponse } from 'next/server'
import dbConnect from '@/lib/mongodb'
import Partner from '@/models/Partner'

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  })
}

export async function POST(request: NextRequest) {
  try {
    console.log('Partner login API called')
    await dbConnect()
    console.log('Database connected for partner')
    
    const { mobile } = await request.json()
    console.log('Partner mobile received:', mobile)

    let partner = await Partner.findOne({ mobile })
    console.log('Partner found:', partner ? 'Yes' : 'No')
    
    if (!partner) {
      partner = await Partner.create({
        mobile,
        name: 'Partner',
        isActive: true
      })
      console.log('New partner created:', partner._id)
    }

    // No code is minted or returned here, and none is written to the log.
    // This used to generate a six-digit number, print it, and hand it back in
    // the response -- so anyone who knew a captain's phone number could ask
    // for their code and read it straight out of the reply. The code was never
    // stored either, so it could not have signed anyone in: it was a leak with
    // no purpose. Phone sign-in runs through /api/auth/send-otp and
    // /api/auth/verify-otp; this route only resolves the account.
    //
    // The partner document is no longer returned whole. It carries the
    // Aadhaar and licence scans as base64 and the captain's bank account and
    // IFSC, none of which a caller needs to know who they are, and all of
    // which were being handed out for any phone number.
    return NextResponse.json({
      success: true,
      data: {
        partnerId: partner._id,
        message: 'Account ready',
        isExistingUser: !!partner.name && partner.name !== 'Partner',
        partner: {
          _id: partner._id,
          name: partner.name,
          mobile: partner.mobile,
          kycStatus: partner.kycStatus,
          isActive: partner.isActive,
          isVerified: partner.isVerified,
        },
      }
    })
  } catch (error) {
    console.error('Partner login API error:', error)
    return NextResponse.json({ 
      success: false, 
      error: error instanceof Error ? error.message : 'Login failed' 
    }, { status: 500 })
  }
}